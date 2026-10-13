import { readFile } from "node:fs/promises";
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

const url = process.env.CCFSEND_DATABASE_URL;

if (!url || new URL(url).hostname !== "127.0.0.1") {
	throw new Error("Run bun run test:worker with an isolated local database");
}

const schemaPath = new URL("./w-backend/migrations/0001_initial.sql", import.meta.url);
const schema = await readFile(schemaPath, "utf8");
const tables = Array.from(schema.matchAll(/CREATE TABLE (\w+)/g), (match) => match[1]).reverse();
const drops = tables.map((table) => `DROP TABLE IF EXISTS ${table};`).join("\n");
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
					TEST_RESET_SQL: `PRAGMA foreign_keys=OFF;\n${drops}\n${schema}`,
				},
			},
		}),
	],
	test: { include: ["tests/worker/**/*.test.ts"], testTimeout: 30_000 },
});
