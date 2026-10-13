import type { AppBindings, Session, Actor, ApiKey } from "../types.ts";
import type { User } from "@ccfsend/shared-libs/account.ts";
import { fail } from "../lib/http.ts";
import { hash } from "./crypto.ts";
import { prepareStatement } from "../storage/db.ts";

export const SESSION_COOKIE = "__Host-cdfsend";

export function readSessionToken(request: Request) {
	const cookies = request.headers.get("Cookie") ?? "";
	const match = /(?:^|;\s*)__Host-cdfsend=([A-Za-z0-9_-]{43})(?:;|$)/.exec(cookies);
	return match?.[1] ?? null;
}

export async function requireSession(request: Request, env: AppBindings) {
	const token = readSessionToken(request);
	if (!token) fail(401, "missing_api_key", "Sign in to continue");
	const sessionHash = await hash(token);
	const session = (await prepareStatement(
		env,
		"SELECT * FROM sessions WHERE hash=? AND expires_at>?",
		sessionHash,
		Date.now(),
	).first()) as Session | null;
	if (!session) fail(401, "invalid_api_key", "Session expired; sign in again");
	const user = (await prepareStatement(
		env,
		"SELECT * FROM users WHERE id=?",
		session.user_id,
	).first()) as User | null;
	if (!user) fail(401, "invalid_api_key", "Account unavailable");
	return { user, session, sessionHash };
}

export async function requireOrganizationSessionActor(
	request: Request,
	env: AppBindings,
	orgId: string,
): Promise<Actor> {
	const current = await requireSession(request, env);
	const membership = (await prepareStatement(
		env,
		"SELECT role FROM memberships WHERE org_id=? AND user_id=?",
		orgId,
		current.user.id,
	).first()) as { role: "owner" | "admin" | "member" } | null;
	if (!membership) fail(404, "not_found", "Organization not found");
	return {
		orgId,
		userId: current.user.id,
		role: membership.role,
		credentialId: current.user.id,
		domainId: null,
		permission: "full_access",
		authAt: current.session.auth_at,
		isOperator: Boolean(current.user.is_operator),
	};
}

export async function requireApiKeyActor(request: Request, env: AppBindings): Promise<Actor> {
	const authorization = request.headers.get("Authorization") ?? "";
	const match = /^Bearer (cdf_[A-Za-z0-9_-]{43})$/.exec(authorization);
	if (!match) fail(401, "missing_api_key", "A ccfsend Bearer API key is required");
	const keyHash = await hash(match[1]);
	const key = (await prepareStatement(
		env,
		"SELECT * FROM api_keys WHERE hash=?",
		keyHash,
	).first()) as ApiKey | null;
	if (!key) fail(401, "invalid_api_key", "API key invalid or revoked");
	return {
		orgId: key.org_id,
		userId: null,
		role: "admin",
		credentialId: key.id,
		domainId: key.domain_id,
		permission: key.permission,
		authAt: 0,
		isOperator: false,
	};
}

export function requireManagement(actor: Actor) {
	if (actor.role === "member" || actor.permission !== "full_access") {
		fail(403, "restricted_api_key", "Management access required");
	}
}

export function requireRecentAuthentication(actor: { auth_at: number } | Actor) {
	const hasSessionTimestamp = "auth_at" in actor;
	const authenticatedAt = hasSessionTimestamp ? actor.auth_at : actor.authAt;
	const authenticationDeadline = Date.now() - 5 * 60_000;

	if (authenticatedAt < authenticationDeadline) {
		fail(403, "reauthentication_required", "Verify your passkey again to continue");
	}
}

export async function consumeRateLimit(
	env: AppBindings,
	key: string,
	limit: number,
	amount: number = 1,
) {
	const elapsedMinutes = Date.now() / 60_000;
	const window = Math.floor(elapsedMinutes);
	const counterKey = `${key}:${window}`;
	const expires = (window + 2) * 60_000;
	const count = await prepareStatement(
		env,
		"INSERT INTO rate_limits(key,count,expires_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=count+excluded.count RETURNING count",
		counterKey,
		amount,
		expires,
	).first("count");

	if (Number(count) > limit) {
		fail(429, "rate_limit_exceeded", "Rate limit exceeded; retry after one minute");
	}
}

export function parseConfiguredLimit(value: string, fallback: number) {
	const limit = Number(value);
	const validLimit = Number.isSafeInteger(limit) && limit > 0;
	return validLimit ? limit : fallback;
}

export async function enforceAuthenticationRateLimit(request: Request, env: AppBindings) {
	const clientAddress = request.headers.get("CF-Connecting-IP") ?? "local";
	const clientHash = await hash(clientAddress);
	await consumeRateLimit(env, `auth:${clientHash}`, parseConfiguredLimit(env.AUTH_RATE_LIMIT, 30));
}

export function buildSessionCookie(token: string) {
	return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`;
}
