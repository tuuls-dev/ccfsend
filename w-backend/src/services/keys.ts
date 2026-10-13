import type { Transaction, Actor } from "../types.ts";
import { createKey } from "@ccfsend/shared-libs/schema.ts";
import { fail, parseValidatedInput } from "../lib/http.ts";
import { hash, generateRandomToken } from "../security/crypto.ts";
import { requireManagement } from "../security/access.ts";
import { prepareStatement, queueWrite, queueAuditEvent } from "../storage/db.ts";
import { getDomain } from "./domains.ts";

export async function addKey(tx: Transaction, actor: Actor, raw: unknown) {
	requireManagement(actor);
	const input = parseValidatedInput(createKey, raw);
	if (input.domain_id) await getDomain(tx.env, actor, input.domain_id);
	const token = generateRandomToken("cdf_");
	const id = crypto.randomUUID();
	const tokenHash = await hash(token);
	const domainId = input.domain_id ?? null;
	queueWrite(
		tx,
		"INSERT INTO api_keys(id,org_id,name,hash,prefix,permission,domain_id,created_at) VALUES(?,?,?,?,?,?,?,?)",
		id,
		actor.orgId,
		input.name,
		tokenHash,
		token.slice(0, 12),
		input.permission,
		domainId,
		Date.now(),
	);
	queueAuditEvent(tx, actor, "key.create", id);
	return { id, token };
}

export async function removeKey(tx: Transaction, actor: Actor, id: string) {
	requireManagement(actor);
	const row = await prepareStatement(
		tx.env,
		"SELECT id FROM api_keys WHERE org_id=? AND id=?",
		actor.orgId,
		id,
	).first();
	if (!row) fail(404, "not_found", "API key not found");
	queueWrite(tx, "DELETE FROM api_keys WHERE org_id=? AND id=?", actor.orgId, id);
	queueAuditEvent(tx, actor, "key.remove", id);
	return { id, deleted: true };
}
