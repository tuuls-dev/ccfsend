import type { AppContext } from "../types.ts";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { createJsonResponse, readJson } from "../lib/http.ts";
import { listPage } from "../lib/pagination.ts";
import { commitTransaction } from "../storage/db.ts";
import { addKey, removeKey } from "../services/keys.ts";

export async function listKeys(c: AppContext) {
	return createJsonResponse(
		await listPage(c.env, c.get("actor").orgId, "api_keys", new URL(c.req.url)),
	);
}

export async function createKey(c: AppContext) {
	const tx = c.get("transaction");
	const result = await addKey(
		tx,
		c.get("actor"),
		await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
	);
	await commitTransaction(tx);
	return createJsonResponse(result);
}

export async function deleteKey(c: AppContext<"/:id">) {
	const tx = c.get("transaction");
	const result = await removeKey(tx, c.get("actor"), c.req.param("id"));
	await commitTransaction(tx);
	return createJsonResponse(result);
}
