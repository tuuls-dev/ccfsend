import type { AppContext, EmailRow } from "../types.ts";
import { createJsonResponse, readJson } from "../lib/http.ts";
import { listPage } from "../lib/pagination.ts";
import { buildEmailMetadataResponse, getEmail } from "../services/email/history.ts";
import { processEmailSendRequest } from "../services/email/send.ts";

export async function listEmails(c: AppContext) {
	const page = await listPage(c.env, c.get("actor").orgId, "emails", new URL(c.req.url));
	return createJsonResponse(
		Object.assign(page, {
			data: page.data.map((row) => buildEmailMetadataResponse(row as EmailRow)),
		}),
	);
}

export async function retrieveEmail(c: AppContext<"/:id">) {
	return createJsonResponse(await getEmail(c.env, c.get("actor"), c.req.param("id")));
}

export async function sendEmail(c: AppContext) {
	return processEmailSendRequest(
		c.req.raw,
		c.get("transaction"),
		c.get("actor"),
		await readJson(c.req.raw),
	);
}

export async function sendEmailBatch(c: AppContext) {
	return processEmailSendRequest(
		c.req.raw,
		c.get("transaction"),
		c.get("actor"),
		await readJson(c.req.raw),
		true,
	);
}
