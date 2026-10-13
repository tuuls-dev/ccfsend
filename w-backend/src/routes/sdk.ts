import type { AppEnv } from "../types.ts";
import { Hono } from "hono";
import { fail } from "../lib/http.ts";
import {
	authenticateApiKey,
	enforceManagementAccessAndRateLimit,
	rejectUnsupportedFeature,
} from "../middleware/sdk.ts";
import { attachTransactionSnapshot } from "../middleware/transaction.ts";
import { listEmails, retrieveEmail, sendEmail, sendEmailBatch } from "./emails.ts";
import { listDomains, retrieveDomain, createDomain, deleteDomain } from "./domains.ts";
import { listKeys, createKey, deleteKey } from "./keys.ts";

export function isSDKResource(val: string): val is SDKResource {
	return sdkResources.has(val as SDKResource);
}

export const sdkResources = new Set([
	"emails",
	"domains",
	"api-keys",
	"contacts",
	"audiences",
	"segments",
	"broadcasts",
	"webhooks",
	"templates",
	"events",
	"logs",
	"suppressions",
	"topics",
	"automations",
	"usage",
	"oauth",
	"contact-properties",
] as const);

type SDKResource = typeof sdkResources extends Set<infer Resource> ? Resource : never;

const routes: Hono<AppEnv> = new Hono();

for (const resource of sdkResources) {
	routes.use(`/${resource}/*`, attachTransactionSnapshot, authenticateApiKey);
}

routes.post("/emails", sendEmail);
routes.post("/emails/batch", sendEmailBatch);
routes.post("/emails/*", () => fail(501, "validation_error", "Email operation unsupported"));

for (const resource of sdkResources) {
	routes.use(`/${resource}/*`, enforceManagementAccessAndRateLimit);
}

routes.get("/emails", listEmails);
routes.get("/emails/:id", retrieveEmail);
routes.get("/domains", listDomains);
routes.get("/domains/:id", retrieveDomain);
routes.post("/domains", createDomain);
routes.delete("/domains/:id", deleteDomain);
routes.get("/api-keys", listKeys);
routes.post("/api-keys", createKey);
routes.delete("/api-keys/:id", deleteKey);
routes.all("/domains/:id?", () =>
	fail(501, "validation_error", "Domain configuration is managed in Cloudflare, not ccfsend"),
);
routes.all("/api-keys/:id?", () =>
	fail(501, "validation_error", "API key operation unsupported; create or revoke keys instead"),
);

for (const resource of sdkResources) {
	routes.all(`/${resource}/*`, rejectUnsupportedFeature);
}

export default routes;
