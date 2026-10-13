import type { AppContext, Domain } from "../types.ts";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { createJsonResponse, readJson } from "../lib/http.ts";
import { listPage } from "../lib/pagination.ts";
import { commitTransaction } from "../storage/db.ts";
import { addDomain, removeDomain, getDomain, buildDomainResponse } from "../services/domains.ts";

export async function listDomains(c: AppContext) {
	const page = await listPage(c.env, c.get("actor").orgId, "domains", new URL(c.req.url));
	return createJsonResponse(
		Object.assign(page, {
			data: page.data.map((row) => buildDomainResponse(row as Domain)),
		}),
	);
}

export async function retrieveDomain(c: AppContext<"/:id">) {
	return createJsonResponse(
		buildDomainResponse(await getDomain(c.env, c.get("actor"), c.req.param("id"))),
	);
}

export async function createDomain(c: AppContext) {
	const tx = c.get("transaction");
	const result = await addDomain(
		tx,
		c.get("actor"),
		await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
	);
	await commitTransaction(tx);
	return createJsonResponse(result);
}

export async function deleteDomain(c: AppContext<"/:id">) {
	const tx = c.get("transaction");
	const result = await removeDomain(tx, c.get("actor"), c.req.param("id"));
	await commitTransaction(tx);
	return createJsonResponse(result);
}
