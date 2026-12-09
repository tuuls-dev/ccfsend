import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";
import LibsqlDatabase from "libsql";
import { applyMigrations } from "migratrom";
import { libsqlAdapter } from "migratrom/adapters/sqlite";
import { dialect, migrations } from "../w-backend/migrations/index.ts";

export async function applyPendingMigrations(
	{ url, authToken }: { url: string; authToken?: string },
	pendingMigrations = migrations,
) {
	// The libsql constructor accepts authToken, but its published Options type omits it.
	const options: ConstructorParameters<typeof LibsqlDatabase>[1] & { authToken?: string } = {
		authToken,
	};
	const database = new LibsqlDatabase(url, options);

	try {
		return await applyMigrations(pendingMigrations, { db: libsqlAdapter(database), dialect });
	} finally {
		database.close();
	}
}

async function runRemoteMigrations() {
	if (process.argv[2] !== "--remote") throw new Error("Use db:migrate:local or db:migrate:remote");
	const config = parseEnv(await readFile(".env.turso", "utf8"));
	const url = config.TURSO_DATABASE_URL;
	const authToken = config.TURSO_AUTH_TOKEN;

	if (!url || !authToken) {
		throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env.turso");
	}

	if (!["libsql:", "https:", "http:"].includes(new URL(url).protocol)) {
		throw new Error("TURSO_DATABASE_URL must point to a remote libSQL server");
	}

	await applyPendingMigrations({ url, authToken });
	console.log("Turso migrations applied");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await runRemoteMigrations();
}
