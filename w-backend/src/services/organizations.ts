import type { AppBindings, Transaction, Actor } from "../types.ts";
import type { User } from "@ccfsend/shared-libs/account.ts";
import { z } from "zod";
import { organization, invite, membership, id } from "@ccfsend/shared-libs/schema.ts";
import { fail, parseValidatedInput } from "../lib/http.ts";
import { prepareStatement, queueWrite, queueAuditEvent, commitTransaction } from "../storage/db.ts";
import {
	requireManagement,
	requireRecentAuthentication,
	requireSession,
} from "../security/access.ts";
import { hash, generateRandomToken } from "../security/crypto.ts";
import { getInvitationByToken } from "./auth.ts";
import { requireDashboardOrigin } from "../security/origin.ts";

export async function requireOperator(request: Request, env: AppBindings) {
	const current = await requireSession(request, env);
	if (!current.user.is_operator) fail(403, "restricted_api_key", "Instance owner access required");
	requireRecentAuthentication(current.session);
	return current;
}

async function queueInvitation(
	request: Request,
	tx: Transaction,
	orgId: string | null,
	accountHandle: string,
	assignedRole: "owner" | "admin" | "member",
	purpose: string = "invite",
	userId: string | null = null,
) {
	const site = requireDashboardOrigin(request);
	const token = generateRandomToken();
	const id = crypto.randomUUID();
	const tokenHash = await hash(token);
	const expiresAt = Date.now() + 24 * 3600_000;
	queueWrite(
		tx,
		"INSERT INTO invitations(id,token_hash,handle,org_id,role,purpose,user_id,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
		id,
		tokenHash,
		accountHandle,
		orgId,
		assignedRole,
		purpose,
		userId,
		expiresAt,
		Date.now(),
	);
	return {
		id,
		url: `${site.origin}/#${purpose}=${token}`,
		expires_at: new Date(expiresAt).toISOString(),
	};
}

export async function createOrganization(request: Request, tx: Transaction, raw: unknown) {
	const operator = await requireOperator(request, tx.env);
	const input = parseValidatedInput(organization, raw);
	const orgId = crypto.randomUUID();
	queueWrite(
		tx,
		"INSERT INTO organizations(id,name,created_at) VALUES(?,?,?)",
		orgId,
		input.name,
		Date.now(),
	);
	let invitation = null;
	if (input.handle === operator.user.handle) {
		queueWrite(
			tx,
			"INSERT INTO memberships(org_id,user_id,role) VALUES(?,?,'owner')",
			orgId,
			operator.user.id,
		);
	} else invitation = await queueInvitation(request, tx, orgId, input.handle, "owner");
	queueWrite(
		tx,
		"INSERT INTO audit(org_id,actor_id,action,target_id,created_at) VALUES(?,?,'organization.create',?,?)",
		orgId,
		operator.user.id,
		orgId,
		Date.now(),
	);
	await commitTransaction(tx);
	return { id: orgId, invitation };
}

function requireDashboardAdmin(actor: Actor) {
	requireManagement(actor);
	if (!actor.userId) fail(403, "restricted_api_key", "Dashboard session required");
	requireRecentAuthentication(actor);
}

export async function inviteMember(request: Request, tx: Transaction, actor: Actor, raw: unknown) {
	requireDashboardAdmin(actor);
	const input = parseValidatedInput(invite, raw);

	if (input.role === "owner" && actor.role !== "owner") {
		fail(403, "restricted_api_key", "Only owners can invite owners");
	}

	const member = await prepareStatement(
		tx.env,
		"SELECT m.user_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=? AND u.handle=?",
		actor.orgId,
		input.handle,
	).first();
	if (member) fail(409, "conflict", "Account already belongs to this organization");
	const invitation = await queueInvitation(request, tx, actor.orgId, input.handle, input.role);
	queueAuditEvent(tx, actor, "member.invite", invitation.id);
	return invitation;
}

export async function acceptInvitation(request: Request, tx: Transaction, raw: unknown) {
	const input = parseValidatedInput(z.object({ token: z.string().min(16).max(256) }).strict(), raw);
	const current = await requireSession(request, tx.env);
	requireRecentAuthentication(current.session);
	const invitation = await getInvitationByToken(tx.env, input.token);

	if (invitation.purpose !== "invite" || invitation.handle !== current.user.handle) {
		fail(403, "restricted_api_key", "Invitation belongs to another account");
	}

	queueWrite(
		tx,
		"INSERT INTO memberships(org_id,user_id,role) VALUES(?,?,?) ON CONFLICT(org_id,user_id) DO NOTHING",
		invitation.org_id,
		current.user.id,
		invitation.role,
	);
	queueWrite(tx, "DELETE FROM invitations WHERE id=?", invitation.id);
	await commitTransaction(tx);
	return { ok: true };
}

export async function createRecoveryInvitation(request: Request, tx: Transaction, raw: unknown) {
	const current = await requireOperator(request, tx.env);
	const input = parseValidatedInput(z.object({ userId: id }).strict(), raw);
	const user = (await prepareStatement(
		tx.env,
		"SELECT * FROM users WHERE id=?",
		input.userId,
	).first()) as User | null;
	if (!user) fail(404, "not_found", "Account not found");

	if (user.is_operator) {
		fail(403, "restricted_api_key", "Enroll a backup passkey for the instance owner");
	}

	queueWrite(tx, "DELETE FROM invitations WHERE purpose='recover' AND user_id=?", user.id);
	const invitation = await queueInvitation(
		request,
		tx,
		null,
		user.handle,
		"member",
		"recover",
		user.id,
	);
	queueWrite(
		tx,
		"INSERT INTO audit(actor_id,action,target_id,created_at) VALUES(?,'account.recovery',?,?)",
		current.user.id,
		user.id,
		Date.now(),
	);
	await commitTransaction(tx);
	return invitation;
}

export async function listMembers(env: AppBindings, actor: Actor) {
	const result = await prepareStatement(
		env,
		"SELECT u.id,u.handle,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=? ORDER BY u.handle",
		actor.orgId,
	).all();
	return result.results;
}

async function getMemberRole(env: AppBindings, actor: Actor, userId: string) {
	const row = (await prepareStatement(
		env,
		"SELECT role FROM memberships WHERE org_id=? AND user_id=?",
		actor.orgId,
		userId,
	).first()) as { role: string } | null;
	if (!row) fail(404, "not_found", "Member not found");
	return row.role;
}

async function validateOwnerRoleChange(
	env: AppBindings,
	actor: Actor,
	previousRole: string,
	nextRole: string | null,
) {
	const changesOwner = previousRole === "owner" || nextRole === "owner";

	if (changesOwner && actor.role !== "owner") {
		fail(403, "restricted_api_key", "Only owners can change owners");
	}

	if (previousRole !== "owner" || nextRole === "owner") return;
	const owners = await prepareStatement(
		env,
		"SELECT COUNT(*) AS count FROM memberships WHERE org_id=? AND role='owner'",
		actor.orgId,
	).first("count");
	if (Number(owners) < 2) fail(409, "conflict", "Organization must keep an owner");
}

export async function changeMemberRole(tx: Transaction, actor: Actor, raw: unknown) {
	requireDashboardAdmin(actor);
	const input = parseValidatedInput(membership, raw);
	const previousRole = await getMemberRole(tx.env, actor, input.userId);
	await validateOwnerRoleChange(tx.env, actor, previousRole, input.role);
	queueWrite(
		tx,
		"UPDATE memberships SET role=? WHERE org_id=? AND user_id=?",
		input.role,
		actor.orgId,
		input.userId,
	);
	queueAuditEvent(tx, actor, "member.role", input.userId);
	return { ok: true };
}

export async function removeMember(tx: Transaction, actor: Actor, userId: string) {
	requireDashboardAdmin(actor);
	parseValidatedInput(id, userId);
	const previousRole = await getMemberRole(tx.env, actor, userId);
	await validateOwnerRoleChange(tx.env, actor, previousRole, null);
	queueWrite(tx, "DELETE FROM memberships WHERE org_id=? AND user_id=?", actor.orgId, userId);
	// Account and its access to other organizations remain intact.
	queueAuditEvent(tx, actor, "member.remove", userId);
	return { deleted: true };
}

export async function listActiveInvitations(env: AppBindings, actor: Actor) {
	requireManagement(actor);
	return (
		await prepareStatement(
			env,
			"SELECT id,handle,role,purpose,expires_at,created_at FROM invitations WHERE org_id=? AND expires_at>? ORDER BY created_at DESC",
			actor.orgId,
			Date.now(),
		).all()
	).results;
}

export async function revokeInvitation(tx: Transaction, actor: Actor, invitationId: string) {
	requireDashboardAdmin(actor);
	const row = await prepareStatement(
		tx.env,
		"SELECT id FROM invitations WHERE org_id=? AND id=?",
		actor.orgId,
		invitationId,
	).first();
	if (!row) fail(404, "not_found", "Invitation not found");
	queueWrite(tx, "DELETE FROM invitations WHERE org_id=? AND id=?", actor.orgId, invitationId);
	queueAuditEvent(tx, actor, "invitation.revoke", invitationId);
	return { deleted: true };
}
