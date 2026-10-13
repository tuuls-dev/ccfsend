import type { Transaction, AppBindings } from "../types.ts";
import { fail } from "../lib/http.ts";
import { prepareStatement, queueWrite } from "./db.ts";

// Keep bounded rows: at most 768 KiB of UTF-8 per chunk.
const CHUNK_LENGTH = 256 * 1024;

export function serializeBodyChunks(body: { html: string | null; text: string | null }) {
	const serialized = JSON.stringify(body);
	const chunks = [] as string[];
	let offset = 0;

	while (offset < serialized.length) {
		const chunkEnd = offset + CHUNK_LENGTH;
		let end = Math.min(chunkEnd, serialized.length);
		const lastIndex = end - 1;
		const last = serialized.charCodeAt(lastIndex);
		// Keep surrogate pairs together so UTF-8 conversion is lossless.
		if (last >= 0xd800 && last <= 0xdbff) end--;
		chunks.push(serialized.slice(offset, end));
		offset = end;
	}

	return chunks;
}

export function queueBodyChunkInserts(tx: Transaction, emailId: string, chunks: string[]) {
	chunks.forEach((content, position) => {
		queueWrite(
			tx,
			"INSERT INTO email_body_chunks(email_id,position,content) VALUES(?,?,?)",
			emailId,
			position,
			content,
		);
	});
}

/** Called only after authorizing the email's organization and retention window. */
export async function readEmailBody(env: AppBindings, emailId: string, expectedChunks: number) {
	const result = await prepareStatement(
		env,
		"SELECT position,content FROM email_body_chunks WHERE email_id=? ORDER BY position",
		emailId,
	).all();
	const chunks = result.results;
	const incomplete = chunks.length !== expectedChunks;
	const unordered = chunks.some((chunk, position) => chunk.position !== position);

	if (incomplete || unordered) {
		fail(503, "application_error", "Email body temporarily unavailable");
	}

	return JSON.parse(chunks.map((chunk) => chunk.content).join(""));
}
