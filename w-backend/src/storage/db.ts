import type { AppBindings, Transaction, Actor } from "../types.ts";
import type { PreparedStatement } from "./turso.ts";
import { fail } from "../lib/http.ts";

export function prepareStatement(
	env: AppBindings,
	sql: string,
	...values: (string | number | null)[]
) {
	return env.DB.prepare(sql).bind(...values);
}

export async function createTransactionSnapshot(env: AppBindings) {
	const row = await env.DB.prepare("SELECT value FROM revision WHERE id=1").first("value");
	if (typeof row !== "number") fail(503, "application_error", "Apply database migrations first");
	return {
		env,
		version: row,
		writes: [] as PreparedStatement[],
	};
}

export function queueWrite(tx: Transaction, sql: string, ...values: (string | number | null)[]) {
	tx.writes.push(prepareStatement(tx.env, sql, ...values));
}

export async function commitTransaction(tx: Transaction) {
	try {
		await tx.env.DB.batch([
			prepareStatement(
				tx.env,
				"UPDATE revision SET value=CASE WHEN value=? THEN value+1 ELSE -1 END WHERE id=1",
				tx.version,
			),
			...tx.writes,
		]);
	} catch (error) {
		if (error instanceof Error && error.message.includes("CHECK constraint")) {
			fail(409, "conflict", "Concurrent change; refresh and try again");
		}

		throw error;
	}
}

export function queueAuditEvent(tx: Transaction, actor: Actor, action: string, target: string) {
	queueWrite(
		tx,
		"INSERT INTO audit(org_id,actor_id,action,target_id,created_at) VALUES(?,?,?,?,?)",
		actor.orgId,
		actor.credentialId,
		action,
		target,
		Date.now(),
	);
}
