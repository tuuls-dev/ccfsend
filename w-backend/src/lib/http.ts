import type { LogFields } from "./log.ts";
import type { ZodType } from "zod";
import { MAX_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { log, logError } from "./log.ts";

export class ApiError extends Error {
	declare statusCode: number;
	declare details: Record<string, unknown>;
	constructor(
		statusCode: number,
		name: string,
		message: string,
		details: Record<string, unknown> = {},
	) {
		super(message);
		this.statusCode = statusCode;
		this.name = name;
		this.details = details;
	}
}

export function fail(
	status: number,
	name: string,
	message: string,
	details?: Record<string, unknown>,
): never {
	throw new ApiError(status, name, message, details);
}

export function createJsonResponse(body: unknown, status: number = 200, headers: HeadersInit = {}) {
	const result = Response.json(body, { status, headers });
	result.headers.set("Cache-Control", "no-store");
	return result;
}

export function createErrorResponse(error: unknown, context: LogFields = {}) {
	if (error instanceof ApiError) {
		const fields = Object.assign({}, context, {
			error_code: error.name,
			status_code: error.statusCode,
		});

		if (error.statusCode >= 500) {
			logError("api_error", error, fields);
		} else {
			log("warn", "api_error", fields);
		}

		const body = Object.assign(
			{ name: error.name, message: error.message, statusCode: error.statusCode },
			error.details,
		);
		const headers = new Headers();
		if (error.statusCode === 429) headers.set("Retry-After", "60");
		return createJsonResponse(body, error.statusCode, headers);
	}

	logError("internal_error", error, Object.assign({}, context, { status_code: 500 }));
	return createJsonResponse(
		{ name: "application_error", message: "Internal server error", statusCode: 500 },
		500,
	);
}

export function parseValidatedInput<T>(schema: ZodType<T>, value: unknown): T {
	const result = schema.safeParse(value);

	if (!result.success) {
		const message = result.error.issues
			.map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
			.join("; ");
		fail(422, "validation_error", message);
	}

	return result.data;
}

export async function readJson(request: Request, limit: number = MAX_REQUEST) {
	validateJsonTransport(request, limit);
	const body = await readBoundedBody(request, limit);

	try {
		return JSON.parse(new TextDecoder().decode(body)) as unknown;
	} catch {
		fail(400, "validation_error", "Invalid JSON");
	}
}

function validateJsonTransport(request: Request, limit: number) {
	if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
		fail(415, "validation_error", "application/json required");
	}

	if (Number(request.headers.get("Content-Length")) > limit) {
		fail(413, "validation_error", "Request too large");
	}

	if (!request.body) fail(400, "validation_error", "JSON body required");
}

async function readBoundedBody(request: Request, limit: number) {
	const stream = request.body as ReadableStream<Uint8Array>;

	const chunks: Uint8Array[] = [];
	let size = 0;
	const sink = new WritableStream({
		write(chunk: Uint8Array) {
			size += chunk.byteLength;
			if (size > limit) fail(413, "validation_error", "Request too large");
			chunks.push(chunk);
		},
	});
	// A sink failure cancels the source and releases the stream locks.
	await stream.pipeTo(sink);

	const body = new Uint8Array(size);
	let offset = 0;

	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}

	return body;
}
