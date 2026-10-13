import type { Ceremony } from "../types.ts";
import { fail } from "../lib/http.ts";

const localOrigins = new Set(["http://localhost:5173", "http://localhost:5174"]);

export function requireDashboardOrigin(request: Request) {
	const origin = request.headers.get("Origin") ?? "";
	const requestOrigin = new URL(request.url).origin;
	const crossSite = request.headers.get("Sec-Fetch-Site") === "cross-site";
	const configuredOrigin = process.env.DASHBOARD_ORIGIN;
	const productionOrigin = origin.startsWith("https://") && origin === configuredOrigin;
	const allowed = localOrigins.has(origin) || productionOrigin;

	if (!allowed || origin !== requestOrigin || crossSite) {
		fail(403, "restricted_api_key", "Origin not allowed");
	}

	return { origin, rpId: new URL(origin).hostname };
}

export function requireMatchingCeremonyOrigin(ceremony: Ceremony, site: { origin: string }) {
	if (ceremony.origin !== site.origin) {
		fail(403, "validation_error", "Passkey ceremony origin changed");
	}
}
