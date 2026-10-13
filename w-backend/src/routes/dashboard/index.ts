import type { AppEnv } from "../../types.ts";
import { Hono } from "hono";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { fail, createJsonResponse, readJson } from "../../lib/http.ts";
import { validateDashboardRequestOrigin } from "../../middleware/dashboard.ts";
import { attachTransactionSnapshot } from "../../middleware/transaction.ts";
import { getCurrentAccount, removeCredential } from "../../services/auth.ts";
import { acceptInvitation } from "../../services/organizations.ts";
import auth from "./auth.ts";
import instance from "./instance.ts";
import organizations from "./organizations.ts";

const routes: Hono<AppEnv> = new Hono();
routes.use("*", validateDashboardRequestOrigin);
routes.all("/auth", attachTransactionSnapshot, () => fail(404, "not_found", "Endpoint not found"));
routes.route("/auth", auth);
routes.get("/me", async (c, next) => {
	if (c.req.method !== "GET") return next();
	return createJsonResponse(await getCurrentAccount(c.req.raw, c.env));
});
routes.use("*", attachTransactionSnapshot);
routes.post("/invitations/accept", async (c) =>
	createJsonResponse(
		await acceptInvitation(
			c.req.raw,
			c.get("transaction"),
			await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
		),
	),
);
routes.delete("/account/credentials/:credentialId", async (c) =>
	createJsonResponse(
		await removeCredential(c.req.raw, c.get("transaction"), c.req.param("credentialId")),
	),
);
routes.all("/instance", () => fail(404, "not_found", "Endpoint not found"));
routes.route("/instance", instance);
routes.route("/orgs", organizations);
routes.all("*", () => fail(404, "not_found", "Endpoint not found"));

export default routes;
