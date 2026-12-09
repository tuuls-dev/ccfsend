import type { Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createClient } from "@libsql/client/web";
import { createTable, rawSql } from "migratrom";
import { startDatabase } from "../../scripts/local-db.ts";
import { applyPendingMigrations } from "../../scripts/migrate.ts";
import { dialect, migrations } from "../../w-backend/migrations/index.ts";
import { Database } from "../../w-backend/src/storage/turso.ts";

let directory = "";

let server: Awaited<ReturnType<typeof startDatabase>>;

let client: Client;

let database: Database;

beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), "ccfsend-turso-test-"));
	server = await startDatabase(join(directory, "database"));
	client = createClient({ url: server.url });
	database = new Database({ TURSO_DATABASE_URL: server.url, TURSO_AUTH_TOKEN: "" });
});

afterEach(async () => {
	client?.close();
	await server?.stop();
	if (directory) await rm(directory, { recursive: true, force: true });
});

describe("Turso storage and schema migrations", () => {
	it("initializes an empty database and skips applied migrations on rerun", async () => {
		const config = { url: server.url };
		expect((await applyPendingMigrations(config)).applied).toEqual([1, 2, 3, 4, 5, 6]);
		expect(await database.prepare("SELECT value FROM revision WHERE id=1").first("value")).toBe(0);
		await client.execute("INSERT INTO organizations VALUES('preserved','Preserved',1)");
		await client.execute("UPDATE revision SET value=1 WHERE id=1");
		expect((await applyPendingMigrations(config)).applied).toEqual([]);
		expect(await database.prepare("SELECT value FROM revision WHERE id=1").first("value")).toBe(1);
		expect(await database.prepare("SELECT name FROM organizations").first("name")).toBe(
			"Preserved",
		);
		const history = await database
			.prepare("SELECT id FROM __migratron_history__ ORDER BY id")
			.all();
		expect(history.results).toEqual([1, 2, 3, 4, 5, 6].map((id) => ({ id })));
		expect(await database.prepare("SELECT id FROM users").first()).toBeNull();
	});

	it("rolls back both schema changes and the migration record on failure", async () => {
		const config = { url: server.url };
		await applyPendingMigrations(config);
		const createProbe = createTable(
			"main",
			"must_rollback",
			[{ name: "id", typeSql: "INTEGER" }],
			dialect,
		);
		const failedInsert = rawSql({
			label: "Fail after creating the test table",
			execute: [{ sql: "INSERT INTO missing_table VALUES(1)" }],
			postcheck: [{ sql: "SELECT 0" }],
		});
		const migration = { id: 7, parentId: 6, operations: [createProbe, failedInsert] };
		await expect(applyPendingMigrations(config, [...migrations, migration])).rejects.toThrow(
			"no such table: missing_table",
		);
		expect(
			await database.prepare("SELECT name FROM sqlite_schema WHERE name='must_rollback'").first(),
		).toBeNull();
		expect(
			await database.prepare("SELECT id FROM __migratron_history__ WHERE id=7").first(),
		).toBeNull();
		const corrected = { id: 7, parentId: 6, operations: [createProbe] };
		await applyPendingMigrations(config, [...migrations, corrected]);
		expect(
			await database.prepare("SELECT id FROM __migratron_history__ WHERE id=7").first("id"),
		).toBe(7);
	});

	it("rejects changes to an applied migration", async () => {
		const config = { url: server.url };
		await applyPendingMigrations(config);
		const [initial, ...remaining] = migrations;
		const changed = { id: initial.id, parentId: initial.parentId, operations: [] };
		await expect(applyPendingMigrations(config, [changed, ...remaining])).rejects.toThrow(
			/checksum/i,
		);
	});

	it("preserves tenant-scoped domains, email body cascading, and email index order", async () => {
		await applyPendingMigrations({ url: server.url });
		await client.batch(
			[
				"INSERT INTO organizations VALUES('a','A',1),('b','B',1)",
				"INSERT INTO domains VALUES('a-domain','a','example.com',1),('b-domain','b','example.com',1)",
				"INSERT INTO emails VALUES('email','a','a-domain','credential','{}','sent',NULL,NULL,1,1,2)",
				"INSERT INTO email_body_chunks VALUES('email',0,'{}')",
			],
			"write",
		);
		await expect(
			client.execute("INSERT INTO domains VALUES('duplicate','a','example.com',1)"),
		).rejects.toThrow(/UNIQUE/);
		await expect(
			client.execute(
				"INSERT INTO api_keys VALUES('key','a','Key','hash','prefix','full_access','a-domain',1)",
			),
		).rejects.toThrow(/CHECK/);
		await client.execute("DELETE FROM emails WHERE id='email'");
		expect(await database.prepare("SELECT email_id FROM email_body_chunks").first()).toBeNull();
		const index = await database
			.prepare(
				`SELECT name, "desc" FROM pragma_index_xinfo('emails_org_time') WHERE key=1 ORDER BY seqno`,
			)
			.all();
		expect(index.results).toEqual([
			{ name: "org_id", desc: 0 },
			{ name: "created_at", desc: 1 },
			{ name: "id", desc: 1 },
		]);
	});

	it("preserves bound values, plain row shapes, RETURNING, and affected-row counts", async () => {
		await applyPendingMigrations({ url: server.url });
		const result = await database
			.prepare("INSERT INTO settings VALUES(?,?) RETURNING key,value")
			.bind("quote'", "🙂")
			.run();
		expect(result).toEqual({ results: [{ key: "quote'", value: "🙂" }], meta: { changes: 1 } });
		expect(
			await database
				.prepare("SELECT value FROM settings WHERE key=?")
				.bind("quote'")
				.first("value"),
		).toBe("🙂");
		await expect(
			database.prepare("INSERT INTO memberships VALUES('missing','missing','owner')").run(),
		).rejects.toThrow();
	});

	it("rolls back earlier writes when any batch statement fails", async () => {
		await applyPendingMigrations({ url: server.url });
		await expect(
			database.batch([
				database.prepare("INSERT INTO settings VALUES('rolled-back','1')"),
				database.prepare("INSERT INTO revision VALUES(2,-1)"),
			]),
		).rejects.toThrow();
		expect(
			await database.prepare("SELECT value FROM settings WHERE key='rolled-back'").first(),
		).toBeNull();
	});
});
