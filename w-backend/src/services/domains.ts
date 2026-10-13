import type { Domain, AppBindings, Actor, Transaction } from "../types.ts";
import { createDomain } from "@ccfsend/shared-libs/schema.ts";
import { fail, parseValidatedInput } from "../lib/http.ts";
import { prepareStatement, queueWrite, queueAuditEvent } from "../storage/db.ts";
import { requireManagement } from "../security/access.ts";

export function buildDomainResponse(row: Domain) {
	return {
		object: "domain",
		id: row.id,
		name: row.name,
		created_at: new Date(row.created_at).toISOString(),
		status: "not_started",
		region: "us-east-1",
		records: [],
		open_tracking: false,
		click_tracking: false,
		capabilities: { sending: "enabled", receiving: "disabled" },
		cdfsend: { registration: "registered", readiness: "unknown", configuration: "cloudflare" },
	};
}

export async function getDomain(env: AppBindings, actor: Actor, id: string) {
	const row = (await prepareStatement(
		env,
		"SELECT * FROM domains WHERE org_id=? AND id=?",
		actor.orgId,
		id,
	).first()) as Domain | null;
	if (!row) fail(404, "not_found", "Domain not found");
	return row;
}

export async function addDomain(tx: Transaction, actor: Actor, raw: unknown) {
	requireManagement(actor);
	const input = parseValidatedInput(createDomain, raw);
	const exists = await prepareStatement(
		tx.env,
		"SELECT id FROM domains WHERE org_id=? AND name=?",
		actor.orgId,
		input.name,
	).first();
	if (exists) fail(409, "conflict", "Domain already registered in this organization");
	const row = {
		id: crypto.randomUUID(),
		org_id: actor.orgId,
		name: input.name,
		created_at: Date.now(),
	};
	queueWrite(
		tx,
		"INSERT INTO domains(id,org_id,name,created_at) VALUES(?,?,?,?)",
		row.id,
		row.org_id,
		row.name,
		row.created_at,
	);
	queueAuditEvent(tx, actor, "domain.add", row.id);
	return buildDomainResponse(row);
}

export async function removeDomain(tx: Transaction, actor: Actor, id: string) {
	requireManagement(actor);
	await getDomain(tx.env, actor, id);
	queueWrite(tx, "DELETE FROM api_keys WHERE org_id=? AND domain_id=?", actor.orgId, id);
	queueWrite(tx, "DELETE FROM domains WHERE org_id=? AND id=?", actor.orgId, id);
	queueAuditEvent(tx, actor, "domain.remove", id);
	return { object: "domain", id, deleted: true };
}
