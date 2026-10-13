import type { AppEnv } from "./types.ts";
import { Hono } from "hono";
import { routePath } from "hono/route";
import { createErrorResponse, createJsonResponse } from "./lib/http.ts";
import { setResponseSecurityHeaders } from "./middleware/security.ts";
import dashboard from "./routes/dashboard/index.ts";
import sdk, { isSDKResource } from "./routes/sdk.ts";

const app: Hono<AppEnv> = new Hono({
	getPath: normalizeRequestPath,
});
app.use("*", setResponseSecurityHeaders);
app.onError((error, c) =>
	createErrorResponse(error, { method: c.req.method, route: routePath(c) }),
);
app.all("/health", () => createJsonResponse({ name: "ccfsend", status: "ok" }));
// The dashboard namespace starts at /api/, leaving bare /api to the SPA as before.
app.all("/api", (c) => c.env.ASSETS.fetch(c.req.raw));
app.route("/api", dashboard);
app.route("/", sdk);
app.notFound((c) => c.env.ASSETS.fetch(c.req.raw));

export default app;

function normalizeRequestPath(request: Request) {
	const path = new URL(request.url).pathname;
	const segments = path.split("/").filter(Boolean);
	if (!segments[0] || !isSDKResource(segments[0])) return path;
	// The SDK dispatcher historically ignored empty segments. Keep the raw request
	// unchanged so idempotency scopes and asset forwarding retain the original URL.
	return `/${segments.join("/")}`;
}
