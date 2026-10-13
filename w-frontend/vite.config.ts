import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { cloudflare } from "@cloudflare/vite-plugin";
import svelteConfig from "./svelte.config.ts";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig(({ mode, command }) => {
	const e2e = mode === "e2e";
	const port = e2e ? 5174 : 5173;
	const logLevel = e2e ? "warn" : "info";
	const testStoragePath = process.env.CCFSEND_TEST_STORAGE ?? ".wrangler/e2e";
	const storagePath = e2e ? testStoragePath : ".wrangler/state";
	const persistState = { path: resolve(repositoryRoot, storagePath) };
	const configPath = resolve(repositoryRoot, "wrangler.jsonc");
	const outDir = resolve(repositoryRoot, "dist");
	return {
		// Local email simulation logs message contents at info level.
		logLevel,
		plugins: [
			cloudflare({
				configPath,
				remoteBindings: !e2e,
				viteEnvironment: { name: "worker" },
				config: (config) => {
					if (command !== "serve" || !process.env.CCFSEND_DATABASE_URL) return {};
					return {
						vars: Object.assign({}, config.vars, {
							TURSO_DATABASE_URL: process.env.CCFSEND_DATABASE_URL,
							TURSO_AUTH_TOKEN: "",
						}),
					};
				},
				persistState,
			}),
			// Vite bundles this TypeScript config; do not ask Node to import it directly.
			svelte(Object.assign({ configFile: false as const }, svelteConfig)),
		],
		envDir: repositoryRoot,
		build: { outDir, emptyOutDir: true },
		server: { port, strictPort: true },
		preview: { port: 5173, strictPort: true },
	};
});
