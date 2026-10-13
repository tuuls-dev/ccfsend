import type { AppBindings, Actor, Transaction } from "../../types.ts";
import { ApiError, fail, createJsonResponse, createErrorResponse } from "../../lib/http.ts";
import { normalizeEmail } from "./normalize.ts";
import { claimIdempotencyScope, storeIdempotencyResponse } from "./idempotency.ts";
import { queueWrite, prepareStatement, commitTransaction } from "../../storage/db.ts";
import {
	parseConfiguredLimit,
	consumeRateLimit,
	requireManagement,
} from "../../security/access.ts";
import { forEachSequential } from "@ccfsend/shared-libs/async.ts";
import { HISTORY_DAYS } from "@ccfsend/shared-libs/schema.ts";
import { serializeBodyChunks, queueBodyChunkInserts } from "../../storage/bodies.ts";
import { log, logError } from "../../lib/log.ts";

type PreparedEmail = ReturnType<typeof normalizeEmail> & { domainId: string };
type Attempt = { id: string; prepared: PreparedEmail };
type SendOutcome = {
	index: number;
	id: string;
	status: string;
	error?: { name: string; message: string; statusCode: number };
};

export async function prepareEmail(
	env: AppBindings,
	actor: Actor,
	raw: unknown,
): Promise<PreparedEmail> {
	const normalized = normalizeEmail(raw);
	const domain = await prepareStatement(
		env,
		"SELECT id FROM domains WHERE org_id=? AND name=?",
		actor.orgId,
		normalized.domain,
	).first("id");

	if (typeof domain !== "string") {
		fail(403, "validation_error", "Register the sender's domain in this organization first");
	}

	if (actor.domainId && actor.domainId !== domain) {
		fail(403, "restricted_api_key", "API key cannot send from this domain");
	}

	return Object.assign(normalized, { domainId: domain });
}

async function consumeSendingQuota(env: AppBindings, actor: Actor, count: number) {
	await consumeRateLimit(
		env,
		`key:${actor.credentialId}`,
		parseConfiguredLimit(env.KEY_RATE_LIMIT, 60),
		count,
	);
	await consumeRateLimit(
		env,
		`org:${actor.orgId}`,
		parseConfiguredLimit(env.ORG_RATE_LIMIT, 300),
		count,
	);
}

function queueEmailAttempt(tx: Transaction, actor: Actor, prepared: PreparedEmail) {
	const id = crypto.randomUUID();
	const body = { html: prepared.builder.html ?? null, text: prepared.builder.text ?? null };
	const chunks = serializeBodyChunks(body);
	const retentionDuration = HISTORY_DAYS * 86400_000;
	const now = Date.now();
	const expiresAt = now + retentionDuration;
	queueWrite(
		tx,
		"INSERT INTO emails(id,org_id,domain_id,credential_id,metadata,status,body_chunks,created_at,expires_at) VALUES(?,?,?,?,?,'processing',?,?,?)",
		id,
		actor.orgId,
		prepared.domainId,
		actor.credentialId,
		JSON.stringify(prepared.metadata),
		chunks.length,
		now,
		expiresAt,
	);
	queueBodyChunkInserts(tx, id, chunks);
	return { id, prepared };
}

function getProviderErrorCode(error: unknown) {
	if (!error || typeof error !== "object") return "E_UNKNOWN";
	if (!("code" in error)) return "E_UNKNOWN";
	return String(error.code);
}

function mapProviderError(env: AppBindings, error: unknown) {
	void env;
	const code = getProviderErrorCode(error);

	if (code.includes("LIMIT_EXCEEDED")) {
		return new ApiError(429, "rate_limit_exceeded", "Cloudflare sending limit exceeded");
	}

	if (code.startsWith("E_HEADER") || code === "E_VALIDATION_ERROR") {
		return new ApiError(422, "validation_error", "Cloudflare rejected message fields or headers", {
			provider_code: code,
		});
	}

	if (code.includes("SENDER") || code.includes("RECIPIENT")) {
		return new ApiError(
			403,
			"validation_error",
			"Cloudflare rejected the sender domain or recipient",
			{ provider_code: code },
		);
	}

	if (code === "E_CONTENT_TOO_LARGE") {
		return new ApiError(413, "validation_error", "Cloudflare rejected the message size");
	}

	return new ApiError(502, "application_error", "Cloudflare email sending failed", {
		provider_code: code,
	});
}

async function sendEmailAttempt(
	env: AppBindings,
	attempt: Attempt,
	index: number,
): Promise<SendOutcome> {
	let result;

	try {
		result = await env.EMAIL.send(attempt.prepared.builder);
	} catch (error) {
		return recordRejectedEmailAttempt(env, attempt.id, index, error);
	}

	try {
		await prepareStatement(
			env,
			"UPDATE emails SET status='sent',message_id=? WHERE id=?",
			result.messageId,
			attempt.id,
		).run();
		return { index, id: attempt.id, status: "sent" };
	} catch (error) {
		// Cloudflare accepted it, but history could not be committed. Never resend.
		logError("email_history_update_failed", error, {
			email_id: attempt.id,
			provider_accepted: true,
			status: "uncertain",
		});
		return {
			index,
			id: attempt.id,
			status: "uncertain",
			error: {
				name: "application_error",
				message: "Cloudflare accepted the email but persistence failed; do not resend",
				statusCode: 502,
			},
		};
	}
}

async function recordRejectedEmailAttempt(
	env: AppBindings,
	id: string,
	index: number,
	error: unknown,
): Promise<SendOutcome> {
	const rejection = mapProviderError(env, error);
	const reportedCode = rejection.details.provider_code ?? "";
	const code = String(reportedCode);
	const uncertain = code === "E_UNKNOWN" || code === "E_INTERNAL_SERVER_ERROR";
	const status = uncertain ? "uncertain" : "failed";
	logError("email_provider_failed", error, {
		email_id: id,
		status,
		error_code: rejection.name,
		status_code: rejection.statusCode,
	});
	const storedError = {
		name: rejection.name,
		message: rejection.message,
		statusCode: rejection.statusCode,
	};

	try {
		await prepareStatement(
			env,
			"UPDATE emails SET status=?,error=? WHERE id=?",
			status,
			JSON.stringify(storedError),
			id,
		).run();
	} catch (persistenceError) {
		logError("email_history_update_failed", persistenceError, {
			email_id: id,
			provider_accepted: false,
			status: "uncertain",
		});
		return { index, id, status: "uncertain", error: storedError };
	}

	return { index, id, status, error: storedError };
}

async function mapWithConcurrencyLimit<T, R>(
	items: T[],
	execute: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results = [] as R[];
	let cursor = 0;

	async function processRemainingItems(): Promise<void> {
		if (cursor >= items.length) return;
		const index = cursor++;
		results[index] = await execute(items[index], index);
		return processRemainingItems();
	}

	await Promise.all(Array.from({ length: Math.min(4, items.length) }, processRemainingItems));
	return results;
}

export async function processEmailSendRequest(
	request: Request,
	tx: Transaction,
	actor: Actor,
	raw: unknown,
	batch: boolean = false,
) {
	if (actor.userId) requireManagement(actor);
	const validation = request.headers.get("x-batch-validation") ?? "strict";

	if (!["strict", "permissive"].includes(validation)) {
		fail(422, "validation_error", "Unknown batch validation mode");
	}

	const inputs = batch ? validateBatchInputs(raw) : [raw];
	const validated = await validateAndPrepareEmailInputs(tx.env, actor, inputs, batch, validation);
	const idempotency = await claimIdempotencyScope(request, tx.env, actor, raw);
	if (idempotency.replay) return idempotency.replay;
	let response;

	try {
		await consumeSendingQuota(tx.env, actor, validated.valid.length);
		const outcomes = await persistAndSendEmails(tx, actor, validated.valid);
		logSendSummary(actor, outcomes, validated.errors.length);
		response = createSendResponse(outcomes, validated.errors, batch, validation);
	} catch (error) {
		response = createErrorResponse(error, { operation: "email_send", org_id: actor.orgId, batch });
	}

	return storeIdempotencyResponse(tx.env, idempotency.scope, response);
}

/** One summary per send request, not per successful message. */
function logSendSummary(actor: Actor, outcomes: SendOutcome[], rejected: number) {
	const sent = outcomes.filter((outcome) => outcome.status === "sent").length;
	const failed = outcomes.filter((outcome) => outcome.status === "failed").length;
	const uncertain = outcomes.filter((outcome) => outcome.status === "uncertain").length;
	const deliveryFailures = failed + uncertain;
	const partial = deliveryFailures > 0 || rejected > 0;
	const level = partial ? "warn" : "info";
	log(level, "email_send_completed", {
		org_id: actor.orgId,
		sent,
		failed,
		uncertain,
		validation_rejected: rejected,
	});
}

function validateBatchInputs(raw: unknown) {
	if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
		fail(422, "validation_error", "Batch must contain 1–100 emails");
	}

	return raw as unknown[];
}

async function validateAndPrepareEmailInputs(
	env: AppBindings,
	actor: Actor,
	inputs: unknown[],
	batch: boolean,
	validation: string,
) {
	const valid = [] as { index: number; prepared: PreparedEmail }[];
	const errors = [] as { index: number; message: string }[];

	await forEachSequential(inputs, async (input, index) => {
		try {
			const objectInput = input && typeof input === "object";
			const hasAttachments = objectInput && "attachments" in input;

			if (batch && hasAttachments) {
				fail(422, "validation_error", "Batch attachments are unsupported");
			}

			valid.push({ index, prepared: await prepareEmail(env, actor, input) });
		} catch (error) {
			if (validation !== "permissive" || !batch || !(error instanceof ApiError)) throw error;
			errors.push({ index, message: error.message });
		}
	});
	return { valid, errors };
}

async function persistAndSendEmails(
	tx: Transaction,
	actor: Actor,
	valid: { index: number; prepared: PreparedEmail }[],
) {
	const attempts = [] as { index: number; attempt: Attempt }[];

	// Commit metadata and bodies atomically before sending. Attachments remain in memory only.
	for (const item of valid) {
		const attempt = queueEmailAttempt(tx, actor, item.prepared);
		attempts.push({ index: item.index, attempt });
	}

	await commitTransaction(tx);
	return mapWithConcurrencyLimit(attempts, (item) =>
		sendEmailAttempt(tx.env, item.attempt, item.index),
	);
}

function createSendResponse(
	outcomes: SendOutcome[],
	errors: { index: number; message: string }[],
	batch: boolean,
	validation: string,
) {
	const failure = outcomes.find((outcome) => outcome.status !== "sent");

	if (failure) {
		const status = failure.error?.statusCode ?? 502;
		return createJsonResponse(
			{
				name: failure.error?.name ?? "application_error",
				message: failure.error?.message ?? "Sending failed",
				statusCode: status,
				cdfsend: { results: outcomes, validation_errors: errors },
			},
			status,
		);
	}

	if (!batch) return createJsonResponse({ id: outcomes[0].id });
	const body = { data: outcomes.map((outcome) => ({ id: outcome.id })) };
	if (validation === "permissive") return createJsonResponse(Object.assign(body, { errors }));
	return createJsonResponse(body);
}
