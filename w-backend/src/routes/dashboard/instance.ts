import type { AppEnv } from "../../types.ts";
import { Hono } from "hono";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { fail, createJsonResponse, readJson } from "../../lib/http.ts";
import { requireOperatorAccess } from "../../middleware/dashboard.ts";
import { prepareStatement } from "../../storage/db.ts";
import { createOrganization, createRecoveryInvitation } from "../../services/organizations.ts";

const routes: Hono<AppEnv> = new Hono();
routes.use("*", requireOperatorAccess);
routes.get("/organizations", async (c) =>
	createJsonResponse(
		(
			await prepareStatement(
				c.env,
				"SELECT id,name,created_at FROM organizations ORDER BY name",
			).all()
		).results,
	),
);
routes.post("/organizations", async (c) =>
	createJsonResponse(
		await createOrganization(
			c.req.raw,
			c.get("transaction"),
			await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
		),
	),
);
routes.get("/users", async (c) =>
	createJsonResponse(
		(await prepareStatement(c.env, "SELECT id,handle,is_operator FROM users ORDER BY handle").all())
			.results,
	),
);
routes.post("/recovery", async (c) =>
	createJsonResponse(
		await createRecoveryInvitation(
			c.req.raw,
			c.get("transaction"),
			await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
		),
	),
);
routes.all("*", () => fail(404, "not_found", "Endpoint not found"));

export default routes;
