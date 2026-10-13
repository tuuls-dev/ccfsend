import type { AppContext } from "../types.ts";
import type { Next } from "hono";
import { fail } from "../lib/http.ts";
import {
	requireOrganizationSessionActor,
	requireRecentAuthentication,
} from "../security/access.ts";
import { requireDashboardOrigin } from "../security/origin.ts";
import { requireOperator } from "../services/organizations.ts";

export async function validateDashboardRequestOrigin(c: AppContext, next: Next) {
	if (c.req.method !== "GET") requireDashboardOrigin(c.req.raw);
	await next();
}

export async function requireOperatorAccess(c: AppContext, next: Next) {
	await requireOperator(c.req.raw, c.env);
	if (c.req.method === "HEAD") fail(404, "not_found", "Endpoint not found");
	await next();
}

export async function attachOrganizationActor(c: AppContext<"/:orgId/:resource/:id?">, next: Next) {
	c.set("actor", await requireOrganizationSessionActor(c.req.raw, c.env, c.req.param("orgId")));
	await next();
}

export async function requireRecentAuthenticationForMutation(c: AppContext, next: Next) {
	if (c.req.method !== "GET") {
		requireRecentAuthentication(c.get("actor"));
		if (c.req.method === "HEAD") fail(405, "validation_error", "Operation not supported");
	}

	await next();
}
