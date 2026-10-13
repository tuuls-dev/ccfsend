export function generateRandomToken(prefix: string = "") {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return (
		prefix +
		btoa(String.fromCharCode(...bytes))
			.replaceAll("+", "-")
			.replaceAll("/", "_")
			.replaceAll("=", "")
	);
}

export async function hash(value: string) {
	const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Deterministic JSON fingerprint, independent of object-property order. */
export function stringifyCanonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stringifyCanonicalJson).join(",")}]`;

	if (value && typeof value === "object") {
		const record = value as Record<string, unknown>;
		const entries = Object.keys(record)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${stringifyCanonicalJson(record[key])}`);
		return `{${entries.join(",")}}`;
	}

	return JSON.stringify(value) ?? "null";
}
