export type LogFields = Record<string, string | number | boolean | null | undefined>;

/** Fields must be safe metadata: never pass requests, credentials, message content, or exception text. */
export function log(level: "error" | "warn" | "info", event: string, fields: LogFields = {}) {
	const entry = JSON.stringify(Object.assign({}, fields, { level, event }));

	if (level === "warn") {
		console.warn(entry);
	} else if (level === "info") {
		console.info(entry);
	} else {
		// Keep errors on console.log as requested; severity is explicit in the JSON.
		console.log(entry);
	}
}

/** Do not serialize arbitrary errors: their messages, names, stacks, and codes can contain private data. */
export function logError(event: string, error: unknown, fields: LogFields = {}) {
	const errorType = classifyErrorType(error);
	log("error", event, Object.assign({}, fields, { error_type: errorType }));
}

function classifyErrorType(error: unknown) {
	if (error instanceof TypeError) return "TypeError";
	if (error instanceof SyntaxError) return "SyntaxError";
	if (error instanceof RangeError) return "RangeError";
	if (error instanceof Error) return "Error";
	return "non_error";
}
