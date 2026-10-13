import type { AppEnv } from "../../types.ts";
import { Hono } from "hono";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { fail, createJsonResponse, readJson } from "../../lib/http.ts";
import { enforceAuthenticationRateLimit } from "../../security/access.ts";
import { createTransactionSnapshot } from "../../storage/db.ts";
import * as auth from "../../services/auth.ts";

const routes: Hono<AppEnv> = new Hono();

routes.get("/status", (c) => {
	if (c.req.method !== "GET") fail(405, "validation_error", "POST required");
	return auth.getAuthStatus(c.env).then(createJsonResponse);
});
routes.use("*", async (c, next) => {
	if (c.req.method !== "POST") fail(405, "validation_error", "POST required");
	await enforceAuthenticationRateLimit(c.req.raw, c.env);
	await next();
});
routes.post("/logout", (c) => auth.logout(c.req.raw, c.env));
routes.use("*", async (c, next) => {
	c.set("authBody", await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST));
	await next();
});
routes.post("/register/options", async (c) =>
	createJsonResponse(await auth.beginRegistration(c.req.raw, c.env, c.get("authBody"))),
);
routes.post("/login/options", async (c) =>
	createJsonResponse(await auth.beginAuthentication(c.req.raw, c.env, c.get("authBody"))),
);
routes.post("/invitation", async (c) =>
	createJsonResponse(await auth.inspectInvitation(c.env, c.get("authBody"))),
);
routes.post("/register/verify", async (c) =>
	auth.finishRegistration(c.req.raw, await createTransactionSnapshot(c.env), c.get("authBody")),
);
routes.post("/login/verify", async (c) =>
	auth.finishAuthentication(c.req.raw, await createTransactionSnapshot(c.env), c.get("authBody")),
);
routes.all("*", () => fail(404, "not_found", "Endpoint not found"));

export default routes;
