import type { AppBindings } from "../types.ts";
import { prepareStatement } from "./db.ts";
import { log, logError } from "../lib/log.ts";

export async function runRetentionMaintenance(env: AppBindings) {
	try {
		await applyRetentionMaintenance(env);
	} catch (error) {
		logError("retention_cleanup_failed", error);
		throw error;
	}
}

async function applyRetentionMaintenance(env: AppBindings) {
	const now = Date.now();
	const processingDeadline = now - 5 * 60_000;
	const auditDeadline = now - 30 * 86400_000;

	const results = await env.DB.batch([
		// Foreign-key cascading removes body chunks in the same transaction.
		prepareStatement(
			env,
			"DELETE FROM emails WHERE id IN (SELECT id FROM emails WHERE expires_at<=? ORDER BY expires_at LIMIT 500)",
			now,
		),
		prepareStatement(
			env,
			"UPDATE emails SET status='uncertain' WHERE status='processing' AND created_at<?",
			processingDeadline,
		),
		prepareStatement(env, "DELETE FROM sessions WHERE expires_at<=?", now),
		prepareStatement(env, "DELETE FROM challenges WHERE expires_at<=?", now),
		prepareStatement(env, "DELETE FROM invitations WHERE expires_at<=?", now),
		prepareStatement(env, "DELETE FROM idempotency WHERE expires_at<=?", now),
		prepareStatement(env, "DELETE FROM rate_limits WHERE expires_at<=?", now),
		prepareStatement(env, "DELETE FROM audit WHERE created_at<?", auditDeadline),
	]);
	const uncertain = results[1].meta.changes;
	log("info", "retention_cleanup", { deleted: results[0].meta.changes, uncertain });

	if (uncertain > 0) {
		log("warn", "stale_email_attempts", { uncertain });
	}
}
