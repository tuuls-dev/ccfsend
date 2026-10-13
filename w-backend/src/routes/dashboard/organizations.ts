import type { AppEnv } from "../../types.ts";
import { Hono } from "hono";
import { MAX_MANAGEMENT_REQUEST } from "@ccfsend/shared-libs/schema.ts";
import { fail, createJsonResponse, readJson } from "../../lib/http.ts";
import {
	attachOrganizationActor,
	requireRecentAuthenticationForMutation,
} from "../../middleware/dashboard.ts";
import { commitTransaction } from "../../storage/db.ts";
import * as org from "../../services/organizations.ts";
import { listEmails, retrieveEmail, sendEmail } from "../emails.ts";
import { listDomains, createDomain, deleteDomain } from "../domains.ts";
import { listKeys, createKey, deleteKey } from "../keys.ts";

const routes: Hono<AppEnv> = new Hono();
routes.use("/:orgId/:resource/:id?", attachOrganizationActor);
// Sending does not require recent passkey verification. It performs its own quota checks.
routes.post("/:orgId/emails", sendEmail);
routes.use("/:orgId/:resource/:id?", requireRecentAuthenticationForMutation);
routes.get("/:orgId/emails", listEmails);
routes.get("/:orgId/emails/:id", retrieveEmail);
routes.get("/:orgId/domains", listDomains);
routes.post("/:orgId/domains", createDomain);
routes.delete("/:orgId/domains/:id", deleteDomain);
routes.get("/:orgId/keys", listKeys);
routes.post("/:orgId/keys", createKey);
routes.delete("/:orgId/keys/:id", deleteKey);
routes.get("/:orgId/members", async (c) =>
	createJsonResponse(await org.listMembers(c.env, c.get("actor"))),
);
routes.get("/:orgId/invitations", async (c) =>
	createJsonResponse(await org.listActiveInvitations(c.env, c.get("actor"))),
);
routes.post("/:orgId/invitations", async (c) => {
	const tx = c.get("transaction");
	const result = await org.inviteMember(
		c.req.raw,
		tx,
		c.get("actor"),
		await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
	);
	await commitTransaction(tx);
	return createJsonResponse(result);
});
routes.patch("/:orgId/members", async (c) => {
	const tx = c.get("transaction");
	const result = await org.changeMemberRole(
		tx,
		c.get("actor"),
		await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST),
	);
	await commitTransaction(tx);
	return createJsonResponse(result);
});
routes.delete("/:orgId/members/:id", async (c) => {
	const tx = c.get("transaction");
	const result = await org.removeMember(tx, c.get("actor"), c.req.param("id"));
	await commitTransaction(tx);
	return createJsonResponse(result);
});
routes.delete("/:orgId/invitations/:id", async (c) => {
	const tx = c.get("transaction");
	const result = await org.revokeInvitation(tx, c.get("actor"), c.req.param("id"));
	await commitTransaction(tx);
	return createJsonResponse(result);
});
routes.all("/:orgId/:resource/:id?", async (c) => {
	if (c.req.method === "GET") fail(404, "not_found", "Endpoint not found");

	if (c.req.method === "POST" && !c.req.param("id")) {
		await readJson(c.req.raw, MAX_MANAGEMENT_REQUEST);
	}

	return fail(405, "validation_error", "Operation not supported");
});

export default routes;
