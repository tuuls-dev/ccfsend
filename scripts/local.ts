import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client/web";
import { startDatabase } from "./local-db.ts";
import { applyPendingMigrations } from "./migrate.ts";

const mode = process.argv[2];
const temporary = mode === "worker-tests" || mode === "e2e";
const directory = temporary ? await mkdtemp(join(tmpdir(), "ccfsend-turso-")) : ".wrangler/turso";
const database = await startDatabase(directory);
const client = createClient({ url: database.url });

try {
	await applyPendingMigrations(client);
	client.close();
	if (mode !== "migrate") process.exitCode = await runLocalCommand(database.url);
} finally {
	client.close();
	await database.stop();
	if (temporary) await rm(directory, { recursive: true, force: true });
}

async function runLocalCommand(url: string) {
	const commands = {
		dev: ["--cwd", "w-frontend", "vite", "--host", "localhost"],
		offline: ["--cwd", "w-frontend", "vite", "--host", "localhost", "--mode", "e2e"],
		e2e: ["--cwd", "w-frontend", "vite", "--host", "localhost", "--mode", "e2e"],
		preview: [
			"wrangler",
			"dev",
			"--config",
			"dist/worker/wrangler.json",
			"--ip",
			"localhost",
			"--port",
			"5173",
			"--var",
			`TURSO_DATABASE_URL:${url}`,
			"--var",
			"TURSO_AUTH_TOKEN:",
		],
		"worker-tests": ["vitest", "run", "--config", "vitest.worker.config.ts"],
	};
	const args = commands[mode as keyof typeof commands];
	if (!args) throw new Error("Unknown local command");
	const logPath = process.env.WRANGLER_LOG_PATH ?? join(tmpdir(), "ccfsend-wrangler-logs");
	const child = spawn("bun", ["run", ...args], {
		stdio: "inherit",
		env: Object.assign({}, process.env, {
			CCFSEND_DATABASE_URL: url,
			TURSO_AUTH_TOKEN: "",
			WRANGLER_LOG_PATH: logPath,
		}),
	});

	const terminateChildProcess = () => {
		child.kill("SIGTERM");
	};

	process.on("SIGINT", terminateChildProcess);
	process.on("SIGTERM", terminateChildProcess);

	try {
		return await new Promise<number>((resolve, reject) => {
			child.once("error", reject);
			child.once("close", (code) => {
				const exitCode = code ?? 1;
				resolve(exitCode);
			});
		});
	} finally {
		process.off("SIGINT", terminateChildProcess);
		process.off("SIGTERM", terminateChildProcess);
	}
}
