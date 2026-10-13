import type { EmailRow, AppBindings, Actor } from "../../types.ts";
import { fail } from "../../lib/http.ts";
import { prepareStatement } from "../../storage/db.ts";
import { requireManagement } from "../../security/access.ts";
import { readEmailBody } from "../../storage/bodies.ts";

export function buildEmailMetadataResponse(row: EmailRow) {
	const metadata = JSON.parse(row.metadata);
	const processingDeadline = Date.now() - 5 * 60_000;
	const staleProcessing = row.status === "processing" && row.created_at < processingDeadline;
	const status = staleProcessing ? "uncertain" : row.status;
	const completed = status === "sent" || status === "failed";
	const lastEvent = completed ? status : "queued";
	const error = row.error ? JSON.parse(row.error) : null;
	return Object.assign({}, metadata, {
		id: row.id,
		object: "email",
		created_at: new Date(row.created_at).toISOString(),
		message_id: row.message_id ?? "",
		last_event: lastEvent,
		cdfsend: { status, error },
	});
}

export async function getEmail(env: AppBindings, actor: Actor, id: string) {
	requireEmailReadAccess(actor);
	const row = (await prepareStatement(
		env,
		"SELECT * FROM emails WHERE org_id=? AND id=? AND expires_at>?",
		actor.orgId,
		id,
		Date.now(),
	).first()) as EmailRow | null;
	if (!row) fail(404, "not_found", "Email not found or retention expired");
	const body = await readEmailBody(env, row.id, row.body_chunks);
	return Object.assign(buildEmailMetadataResponse(row), body);
}

/** Members may read through a dashboard session; sending keys never may. */
export function requireEmailReadAccess(actor: Actor) {
	if (!actor.userId) requireManagement(actor);
}
