import type { AppContext } from "../types.ts";
import type { Next } from "hono";
import { createTransactionSnapshot } from "../storage/db.ts";

export async function attachTransactionSnapshot(c: AppContext, next: Next) {
	// Snapshot before authorization; every write must guard against concurrent revocation.
	c.set("transaction", await createTransactionSnapshot(c.env));
	await next();
}
