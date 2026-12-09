import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

const url = process.env.CCFSEND_DATABASE_URL;

if (!url || new URL(url).hostname !== "127.0.0.1") {
	throw new Error("Run bun run test:worker with an isolated local database");
}

export default defineConfig({
	plugins: [
		cloudflareTest({
			remoteBindings: false,
			wrangler: { configPath: "./wrangler.jsonc" },
			miniflare: {
				bindings: {
					TURSO_DATABASE_URL: url,
					TURSO_AUTH_TOKEN: "",
					DASHBOARD_ORIGIN: "https://dashboard.example.test",
				},
			},
		}),
	],
	test: { include: ["tests/worker/**/*.test.ts"], testTimeout: 30_000 },
});
