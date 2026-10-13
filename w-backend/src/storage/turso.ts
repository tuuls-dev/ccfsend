import type { Value, ResultSet } from "@libsql/client";
import type { AppBindings } from "../types.ts";
import { createClient } from "@libsql/client/web";

type SqlValue = string | number | null;
type Row = Record<string, Value>;
type QueryResult = { results: Row[]; meta: { changes: number } };
type DatabaseConfig = Pick<Env, "TURSO_DATABASE_URL" | "TURSO_AUTH_TOKEN">;

export class Database {
	declare config: DatabaseConfig;
	constructor(config: DatabaseConfig) {
		this.config = config;
	}
	prepare(sql: string) {
		return new PreparedStatement(this, sql, []);
	}
	async batch(statements: PreparedStatement[]) {
		const client = this.createLibsqlClient();

		try {
			const results = await client.batch(statements.map(buildLibsqlStatement), "write");
			return results.map(normalizeQueryResult);
		} finally {
			client.close();
		}
	}
	createLibsqlClient() {
		const url = this.config.TURSO_DATABASE_URL;
		const authToken = this.config.TURSO_AUTH_TOKEN;
		if (!url) throw new Error("TURSO_DATABASE_URL is required");
		const hostname = new URL(url).hostname;
		const local = hostname === "127.0.0.1" || hostname === "localhost";
		if (!local && !authToken) throw new Error("TURSO_AUTH_TOKEN is required");
		return createClient({ url, authToken, intMode: "number" });
	}
	async execute(statement: PreparedStatement) {
		const client = this.createLibsqlClient();

		try {
			return normalizeQueryResult(await client.execute(buildLibsqlStatement(statement)));
		} finally {
			client.close();
		}
	}
}

export class PreparedStatement {
	declare database: Database;
	declare sql: string;
	declare args: SqlValue[];
	constructor(database: Database, sql: string, args: SqlValue[]) {
		this.database = database;
		this.sql = sql;
		this.args = args;
	}
	bind(...args: SqlValue[]) {
		return new PreparedStatement(this.database, this.sql, args);
	}
	all() {
		return this.database.execute(this);
	}
	run() {
		return this.database.execute(this);
	}
	first(): Promise<Row | null>;
	first(column: string): Promise<Value | null>;
	async first(column?: string) {
		const result = await this.all();
		const row = result.results[0];
		if (!row) return null;
		if (column !== undefined) return row[column] ?? null;
		return row;
	}
}

function buildLibsqlStatement(statement: PreparedStatement) {
	return { sql: statement.sql, args: statement.args };
}

function normalizeQueryResult(result: ResultSet): QueryResult {
	const results = result.rows.map((row) => {
		const entries = result.columns.map((column) => [column, row[column]]);
		return Object.fromEntries(entries);
	});
	return { results, meta: { changes: result.rowsAffected } };
}

export function createDatabaseBindings(env: Env): AppBindings {
	return Object.assign({}, env, { DB: new Database(env) });
}
