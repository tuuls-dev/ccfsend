import type { AppContext } from "../types.ts";
import type { Next } from "hono";

function createSecuredResponse(response: Response) {
	const next = new Response(response.body, response);
	next.headers.set("X-Content-Type-Options", "nosniff");
	next.headers.set("X-Frame-Options", "DENY");
	next.headers.set("Referrer-Policy", "no-referrer");
	next.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
	next.headers.set(
		"Content-Security-Policy",
		"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
	);

	if (next.headers.get("Content-Type")?.includes("text/html")) {
		next.headers.set("Cache-Control", "no-store");
	}

	return next;
}

export async function setResponseSecurityHeaders(c: AppContext, next: Next) {
	await next();
	c.res = createSecuredResponse(c.res);
}
