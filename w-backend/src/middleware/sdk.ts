import type { AppContext } from "../types.ts";
import type { Next } from "hono";
import { fail } from "../lib/http.ts";
import {
	requireApiKeyActor,
	requireManagement,
	parseConfiguredLimit,
	consumeRateLimit,
} from "../security/access.ts";

export async function authenticateApiKey(c: AppContext, next: Next) {
	c.set("actor", await requireApiKeyActor(c.req.raw, c.env));
	await next();
}

export async function enforceManagementAccessAndRateLimit(c: AppContext, next: Next) {
	const actor = c.get("actor");
	requireManagement(actor);
	await consumeRateLimit(
		c.env,
		`api:${actor.credentialId}`,
		parseConfiguredLimit(c.env.KEY_RATE_LIMIT, 60),
	);

	// Hono dispatches HEAD through GET routes; keep SDK operations GET-only.
	if (c.req.method === "HEAD") rejectUnsupportedFeature();
	await next();
}

export function rejectUnsupportedFeature() {
	return fail(501, "validation_error", "This Resend feature is not supported by ccfsend v1");
}
