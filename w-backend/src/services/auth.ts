import type { AppBindings, Invitation, Ceremony, Credential, Transaction } from "../types.ts";
import type {
	RegistrationResponseJSON,
	WebAuthnCredential,
	AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import {
	generateRegistrationOptions,
	verifyRegistrationResponse,
	generateAuthenticationOptions,
	verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { z } from "zod";
import { registration, finishPasskey, handle } from "@ccfsend/shared-libs/schema.ts";
import { fail, parseValidatedInput, createJsonResponse } from "../lib/http.ts";
import { prepareStatement, queueWrite, commitTransaction } from "../storage/db.ts";
import { hash, generateRandomToken } from "../security/crypto.ts";
import {
	requireSession,
	requireRecentAuthentication,
	buildSessionCookie,
	readSessionToken,
} from "../security/access.ts";
import { requireDashboardOrigin, requireMatchingCeremonyOrigin } from "../security/origin.ts";

export async function getAuthStatus(env: AppBindings) {
	const setup = await prepareStatement(
		env,
		"SELECT value FROM settings WHERE key='bootstrapped'",
	).first();
	return { bootstrapped: Boolean(setup) };
}

export async function getInvitationByToken(env: AppBindings, token: string) {
	const tokenHash = await hash(token);
	const invitation = (await prepareStatement(
		env,
		"SELECT * FROM invitations WHERE token_hash=? AND expires_at>?",
		tokenHash,
		Date.now(),
	).first()) as Invitation | null;
	if (!invitation) fail(404, "not_found", "Invitation expired or already used");
	return invitation;
}

export async function inspectInvitation(env: AppBindings, raw: unknown) {
	const input = parseValidatedInput(z.object({ token: z.string().min(16).max(256) }).strict(), raw);
	const invitation = await getInvitationByToken(env, input.token);
	const existing = await prepareStatement(
		env,
		"SELECT id FROM users WHERE handle=?",
		invitation.handle,
	).first();
	const name = invitation.org_id
		? await prepareStatement(
				env,
				"SELECT name FROM organizations WHERE id=?",
				invitation.org_id,
			).first("name")
		: null;
	return {
		handle: invitation.handle,
		purpose: invitation.purpose,
		organization: name,
		existing: Boolean(existing),
	};
}

async function resolveRegistrationSubject(
	request: Request,
	env: AppBindings,
	input: z.infer<typeof registration>,
) {
	if (input.purpose === "add") {
		const current = await requireSession(request, env);
		requireRecentAuthentication(current.session);
		return {
			userId: current.user.id,
			handle: current.user.handle,
			invitationId: null,
			sessionHash: current.sessionHash,
		};
	}

	if (input.purpose === "bootstrap") return createBootstrapSubject(env, input);
	const invitationToken = input.token ?? "";
	const invitation = await getInvitationByToken(env, invitationToken);

	if (input.purpose !== invitation.purpose) {
		fail(403, "restricted_api_key", "Invitation purpose mismatch");
	}

	const existing = await prepareStatement(
		env,
		"SELECT id FROM users WHERE handle=?",
		invitation.handle,
	).first("id");

	if (input.purpose === "invite" && existing) {
		fail(409, "existing_account", "Sign in with your existing passkey to accept this invitation");
	}

	const userId = invitation.user_id ?? crypto.randomUUID();
	return { userId, handle: invitation.handle, invitationId: invitation.id, sessionHash: null };
}

async function createBootstrapSubject(env: AppBindings, input: z.infer<typeof registration>) {
	const status = await getAuthStatus(env);
	if (status.bootstrapped) fail(403, "restricted_api_key", "Instance is already configured");
	const accountHandle = parseValidatedInput(handle, input.handle);
	return {
		userId: crypto.randomUUID(),
		handle: accountHandle,
		invitationId: null,
		sessionHash: null,
	};
}

export async function beginRegistration(request: Request, env: AppBindings, raw: unknown) {
	const site = requireDashboardOrigin(request);
	const input = parseValidatedInput(registration, raw);
	const subject = await resolveRegistrationSubject(request, env, input);
	const credentials = await listUserCredentials(env, subject.userId);
	const options = await generateRegistrationOptions({
		rpName: "ccfsend",
		rpID: site.rpId,
		userName: subject.handle,
		userID: new TextEncoder().encode(subject.userId),
		attestationType: "none",
		excludeCredentials: credentials.map((credential) => ({ id: credential.id })),
		authenticatorSelection: { residentKey: "required", userVerification: "required" },
	});
	const ceremonyId = crypto.randomUUID();
	const expiresAt = Date.now() + 5 * 60_000;
	await prepareStatement(
		env,
		"INSERT INTO challenges(id,challenge,purpose,user_id,invitation_id,handle,session_hash,origin,expires_at) VALUES(?,?,?,?,?,?,?,?,?)",
		ceremonyId,
		options.challenge,
		input.purpose,
		subject.userId,
		subject.invitationId,
		subject.handle,
		subject.sessionHash,
		site.origin,
		expiresAt,
	).run();
	return { ceremonyId, options };
}

/** Burn a ceremony before signature verification; verification never admits replay. */
async function consumeCeremony(env: AppBindings, ceremonyId: string) {
	const ceremony = (await prepareStatement(
		env,
		"DELETE FROM challenges WHERE id=? AND expires_at>? RETURNING *",
		ceremonyId,
		Date.now(),
	).first()) as Ceremony | null;
	if (!ceremony) fail(403, "validation_error", "Passkey challenge expired or already used");
	return ceremony;
}

async function listUserCredentials(env: AppBindings, userId: string) {
	const rows = await prepareStatement(
		env,
		"SELECT * FROM credentials WHERE user_id=?",
		userId,
	).all();
	return rows.results as Credential[];
}

async function queueRegistrationChanges(tx: Transaction, ceremony: Ceremony) {
	if (!ceremony.user_id || !ceremony.handle) {
		fail(403, "validation_error", "Invalid registration ceremony");
	}

	if (ceremony.purpose === "bootstrap") {
		if ((await getAuthStatus(tx.env)).bootstrapped) {
			fail(409, "conflict", "Instance already configured");
		}

		queueWrite(
			tx,
			"INSERT INTO users(id,handle,is_operator,created_at) VALUES(?,?,1,?)",
			ceremony.user_id,
			ceremony.handle,
			Date.now(),
		);
		queueWrite(tx, "INSERT INTO settings(key,value) VALUES('bootstrapped','1')");
		queueDefaultOrganizationCreation(tx, ceremony.user_id);
		return;
	}

	if (ceremony.purpose === "add") return;
	const invitation = (await prepareStatement(
		tx.env,
		"SELECT * FROM invitations WHERE id=? AND expires_at>?",
		ceremony.invitation_id,
		Date.now(),
	).first()) as Invitation | null;
	if (!invitation) fail(403, "validation_error", "Invitation expired or already used");

	if (ceremony.purpose === "recover") {
		queueWrite(tx, "DELETE FROM credentials WHERE user_id=?", ceremony.user_id);
		queueWrite(tx, "DELETE FROM sessions WHERE user_id=?", ceremony.user_id);
		queueWrite(
			tx,
			"DELETE FROM invitations WHERE purpose='recover' AND user_id=?",
			ceremony.user_id,
		);
	} else {
		queueWrite(
			tx,
			"INSERT INTO users(id,handle,created_at) VALUES(?,?,?)",
			ceremony.user_id,
			ceremony.handle,
			Date.now(),
		);
		queueWrite(
			tx,
			"INSERT INTO memberships(org_id,user_id,role) VALUES(?,?,?)",
			invitation.org_id,
			ceremony.user_id,
			invitation.role,
		);
	}

	queueWrite(tx, "DELETE FROM invitations WHERE id=?", invitation.id);
}

function queueDefaultOrganizationCreation(tx: Transaction, userId: string) {
	const orgId = crypto.randomUUID();
	queueWrite(
		tx,
		"INSERT INTO organizations(id,name,created_at) VALUES(?,?,?)",
		orgId,
		"Default",
		Date.now(),
	);
	queueWrite(tx, "INSERT INTO memberships(org_id,user_id,role) VALUES(?,?,'owner')", orgId, userId);
}

async function queueSessionCreation(tx: Transaction, userId: string) {
	const token = generateRandomToken();
	const sessionHash = await hash(token);
	const expiresAt = Date.now() + 12 * 3600_000;
	queueWrite(
		tx,
		"INSERT INTO sessions(hash,user_id,auth_at,expires_at) VALUES(?,?,?,?)",
		sessionHash,
		userId,
		Date.now(),
		expiresAt,
	);
	return token;
}

export async function finishRegistration(request: Request, tx: Transaction, raw: unknown) {
	const site = requireDashboardOrigin(request);
	const input = parseValidatedInput(finishPasskey, raw);
	const ceremony = await consumeCeremony(tx.env, input.ceremonyId);
	requireMatchingCeremonyOrigin(ceremony, site);
	if (ceremony.purpose === "authenticate") fail(403, "validation_error", "Wrong ceremony type");

	if (ceremony.purpose === "add") {
		const current = await requireSession(request, tx.env);
		requireRecentAuthentication(current.session);

		if (current.sessionHash !== ceremony.session_hash) {
			fail(403, "restricted_api_key", "Session changed");
		}
	}

	const verified = await verifyRegistration(input.credential, ceremony, site);
	await queueRegistrationChanges(tx, ceremony);
	const userId = ceremony.user_id as string;
	queueWrite(
		tx,
		"INSERT INTO credentials(id,user_id,data,label,created_at) VALUES(?,?,?,?,?)",
		verified.id,
		userId,
		encodeCredential(verified),
		input.label,
		Date.now(),
	);
	const token = await queueSessionCreation(tx, userId);
	await commitTransaction(tx);
	return createJsonResponse({ ok: true }, 200, { "Set-Cookie": buildSessionCookie(token) });
}

/** SimpleWebAuthn validates the untrusted credential, including its transport shape. */
async function verifyRegistration(
	credential: unknown,
	ceremony: Ceremony,
	site: { origin: string; rpId: string },
) {
	try {
		const result = await verifyRegistrationResponse({
			response: credential as RegistrationResponseJSON,
			expectedChallenge: ceremony.challenge,
			expectedOrigin: site.origin,
			expectedRPID: site.rpId,
			requireUserVerification: true,
		});

		if (!result.verified || !result.registrationInfo) {
			fail(403, "validation_error", "Passkey verification failed");
		}

		return result.registrationInfo.credential;
	} catch {
		fail(403, "validation_error", "Passkey verification failed");
	}
}

export async function beginAuthentication(request: Request, env: AppBindings, raw: unknown) {
	const site = requireDashboardOrigin(request);
	const input = parseValidatedInput(z.object({ handle }).strict(), raw);
	const userId = await prepareStatement(
		env,
		"SELECT id FROM users WHERE handle=?",
		input.handle,
	).first("id");
	if (typeof userId !== "string") fail(403, "validation_error", "Account or passkey unavailable");
	const credentials = await listUserCredentials(env, userId);
	const options = await generateAuthenticationOptions({
		rpID: site.rpId,
		userVerification: "required",
		allowCredentials: credentials.map((credential) => ({ id: credential.id })),
	});
	const ceremonyId = crypto.randomUUID();
	const expiresAt = Date.now() + 5 * 60_000;
	const token = readSessionToken(request);
	const sessionHash = token ? await hash(token) : null;
	await prepareStatement(
		env,
		"INSERT INTO challenges(id,challenge,purpose,user_id,session_hash,origin,expires_at) VALUES(?,?,'authenticate',?,?,?,?)",
		ceremonyId,
		options.challenge,
		userId,
		sessionHash,
		site.origin,
		expiresAt,
	).run();
	return { ceremonyId, options };
}

export async function finishAuthentication(request: Request, tx: Transaction, raw: unknown) {
	const site = requireDashboardOrigin(request);
	const input = parseValidatedInput(finishPasskey, raw);
	const ceremony = await consumeCeremony(tx.env, input.ceremonyId);
	requireMatchingCeremonyOrigin(ceremony, site);
	if (ceremony.purpose !== "authenticate") fail(403, "validation_error", "Wrong ceremony type");
	const credential = (await prepareStatement(
		tx.env,
		"SELECT * FROM credentials WHERE id=? AND user_id=?",
		String(input.credential.id),
		ceremony.user_id,
	).first()) as Credential | null;
	if (!credential) fail(403, "validation_error", "Passkey unavailable");
	const data = decodeCredential(credential.data);
	const counter = await verifyAuthentication(input.credential, ceremony, data, site);
	data.counter = counter;
	queueWrite(tx, "UPDATE credentials SET data=? WHERE id=?", encodeCredential(data), credential.id);

	if (ceremony.session_hash) {
		queueWrite(tx, "DELETE FROM sessions WHERE hash=?", ceremony.session_hash);
	}

	const token = await queueSessionCreation(tx, credential.user_id);
	await commitTransaction(tx);
	return createJsonResponse({ ok: true }, 200, { "Set-Cookie": buildSessionCookie(token) });
}

async function verifyAuthentication(
	response: unknown,
	ceremony: Ceremony,
	credential: WebAuthnCredential,
	site: { origin: string; rpId: string },
) {
	try {
		const result = await verifyAuthenticationResponse({
			response: response as AuthenticationResponseJSON,
			credential,
			expectedChallenge: ceremony.challenge,
			expectedOrigin: site.origin,
			expectedRPID: site.rpId,
			requireUserVerification: true,
		});
		if (!result.verified) fail(403, "validation_error", "Passkey verification failed");
		return result.authenticationInfo.newCounter;
	} catch {
		fail(403, "validation_error", "Passkey verification failed");
	}
}

export async function logout(request: Request, env: AppBindings) {
	const current = await requireSession(request, env);
	await prepareStatement(env, "DELETE FROM sessions WHERE hash=?", current.sessionHash).run();
	return createJsonResponse({ ok: true }, 200, {
		"Set-Cookie": "__Host-cdfsend=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
	});
}

export async function getCurrentAccount(request: Request, env: AppBindings) {
	const current = await requireSession(request, env);
	const organizations = await prepareStatement(
		env,
		"SELECT o.*,m.role FROM organizations o JOIN memberships m ON m.org_id=o.id WHERE m.user_id=? ORDER BY o.name",
		current.user.id,
	).all();
	const credentials = await prepareStatement(
		env,
		"SELECT id,label,created_at FROM credentials WHERE user_id=? ORDER BY created_at",
		current.user.id,
	).all();
	return {
		user: current.user,
		organizations: organizations.results,
		credentials: credentials.results,
	};
}

export async function removeCredential(request: Request, tx: Transaction, credentialId: string) {
	parseValidatedInput(z.string().min(1).max(1024), credentialId);
	const current = await requireSession(request, tx.env);
	requireRecentAuthentication(current.session);
	const credentials = await listUserCredentials(tx.env, current.user.id);

	if (!credentials.some((credential) => credential.id === credentialId)) {
		fail(404, "not_found", "Passkey not found");
	}

	if (credentials.length < 2) fail(409, "conflict", "Keep at least one passkey");
	queueWrite(tx, "DELETE FROM credentials WHERE user_id=? AND id=?", current.user.id, credentialId);
	queueWrite(
		tx,
		"DELETE FROM sessions WHERE user_id=? AND hash!=?",
		current.user.id,
		current.sessionHash,
	);
	await commitTransaction(tx);
	return { deleted: true };
}

function encodeCredential(credential: WebAuthnCredential) {
	return JSON.stringify(
		Object.assign({}, credential, { publicKey: Array.from(credential.publicKey) }),
	);
}

function decodeCredential(value: string): WebAuthnCredential {
	const stored = JSON.parse(value);
	return Object.assign({}, stored, { publicKey: new Uint8Array(stored.publicKey) });
}
