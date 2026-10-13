import type { AppBindings, Actor, Idempotency } from "../../types.ts";
import { stringifyCanonicalJson, hash } from "../../security/crypto.ts";
import { fail, createJsonResponse } from "../../lib/http.ts";
import { prepareStatement } from "../../storage/db.ts";
import { log } from "../../lib/log.ts";

export async function claimIdempotencyScope(
	request: Request,
	env: AppBindings,
	actor: Actor,
	raw: unknown,
) {
	const key = request.headers.get("Idempotency-Key");
	if (!key) return { scope: null, replay: null };

	if (key.length > 256 || /[^\x21-\x7e]/.test(key)) {
		fail(422, "validation_error", "Idempotency-Key must be 1–256 printable non-space characters");
	}

	const route = new URL(request.url).pathname;
	const scope = await hash(`${actor.orgId}:${actor.credentialId}:${route}:${key}`);
	const fingerprint = await hash(stringifyCanonicalJson(raw));
	const now = Date.now();
	const expiresAt = now + 24 * 3600_000;
	const row = await prepareStatement(
		env,
		"INSERT INTO idempotency(scope,fingerprint,state,created_at,expires_at) VALUES(?,?,'processing',?,?) ON CONFLICT(scope) DO UPDATE SET fingerprint=excluded.fingerprint,state='processing',response=NULL,status_code=NULL,created_at=excluded.created_at,expires_at=excluded.expires_at WHERE idempotency.expires_at<=? RETURNING scope",
		scope,
		fingerprint,
		now,
		expiresAt,
		now,
	).first();
	if (row) return { scope, replay: null };
	const previous = (await prepareStatement(
		env,
		"SELECT * FROM idempotency WHERE scope=?",
		scope,
	).first()) as Idempotency | null;
	if (!previous) fail(409, "conflict", "Idempotency state changed; retry");

	if (previous.fingerprint !== fingerprint) {
		fail(409, "invalid_idempotent_request", "Idempotency key used with a different payload");
	}

	if (previous.state !== "complete") {
		fail(
			409,
			"concurrent_idempotent_requests",
			"Request is processing or its outcome is uncertain; do not resend with a new key",
		);
	}

	const storedResponse = previous.response ?? "null";
	const statusCode = previous.status_code ?? 500;
	const replay = createJsonResponse(JSON.parse(storedResponse), statusCode, {
		"X-Cdfsend-Replay": "true",
	});
	log("info", "idempotency_replay", { org_id: actor.orgId, status_code: statusCode });
	return { scope, replay };
}

export async function storeIdempotencyResponse(
	env: AppBindings,
	scope: string | null,
	response: Response,
) {
	if (!scope) return response;
	const body = await response.clone().text();
	await prepareStatement(
		env,
		"UPDATE idempotency SET state='complete',response=?,status_code=? WHERE scope=?",
		body,
		response.status,
		scope,
	).run();
	return response;
}
