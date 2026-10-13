import type { Database, PreparedStatement } from "./storage/turso.ts";
import type { Context, MiddlewareHandler } from "hono";
export type AppBindings = Env & { DB: Database };
export type Session = { hash: string; user_id: string; auth_at: number; expires_at: number };
export type Domain = { id: string; org_id: string; name: string; created_at: number };
export type ApiKey = {
	id: string;
	org_id: string;
	name: string;
	hash: string;
	prefix: string;
	permission: "full_access" | "sending_access";
	domain_id: string | null;
	created_at: number;
};
export type EmailRow = {
	id: string;
	org_id: string;
	domain_id: string;
	credential_id: string;
	metadata: string;
	status: "processing" | "sent" | "failed" | "uncertain";
	message_id: string | null;
	error: string | null;
	body_chunks: number;
	created_at: number;
	expires_at: number;
};
export type Invitation = {
	id: string;
	token_hash: string;
	handle: string;
	org_id: string | null;
	role: "owner" | "admin" | "member";
	purpose: string;
	user_id: string | null;
	expires_at: number;
	created_at: number;
};
export type Ceremony = {
	id: string;
	challenge: string;
	purpose: string;
	user_id: string | null;
	invitation_id: string | null;
	handle: string | null;
	session_hash: string | null;
	origin: string;
	expires_at: number;
};
export type Credential = {
	id: string;
	user_id: string;
	data: string;
	label: string;
	created_at: number;
};
export type Idempotency = {
	scope: string;
	fingerprint: string;
	state: string;
	response: string | null;
	status_code: number | null;
	created_at: number;
	expires_at: number;
};
export type Actor = {
	orgId: string;
	userId: string | null;
	role: "owner" | "admin" | "member";
	credentialId: string;
	domainId: string | null;
	permission: "full_access" | "sending_access";
	authAt: number;
	isOperator: boolean;
};
export type Transaction = {
	env: AppBindings;
	version: number;
	writes: PreparedStatement[];
};
export type AppEnv = {
	Bindings: AppBindings;
	Variables: { transaction: Transaction; actor: Actor; authBody: unknown };
};
export type AppContext<Path extends string = string> = Context<AppEnv, Path>;
export type AppMiddleware = MiddlewareHandler<AppEnv>;
