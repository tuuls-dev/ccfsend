import type { Migration } from "migratrom";
import { createIndex, createTable, rawSql, SQLiteDialect } from "migratrom";

export const dialect = new SQLiteDialect();
const memberRole = "TEXT CHECK(role IN ('owner','admin','member'))";

// Keep each migration small: every operation makes several requests on the Turso transaction.
export const migrations: Migration[] = [
	{
		id: 1,
		parentId: null,
		operations: [
			createTable(
				"main",
				"users",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "handle", typeSql: "TEXT UNIQUE" },
					{
						name: "is_operator",
						typeSql: "INTEGER CHECK(is_operator IN (0,1))",
						defaultSql: "DEFAULT 0",
					},
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			createTable(
				"main",
				"settings",
				[
					{ name: "key", typeSql: "TEXT", nullable: true },
					{ name: "value", typeSql: "TEXT" },
				],
				dialect,
				{ columns: ["key"] },
			),
			createTable(
				"main",
				"organizations",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "name", typeSql: "TEXT" },
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			createTable(
				"main",
				"memberships",
				[
					{ name: "org_id", typeSql: "TEXT REFERENCES organizations(id)" },
					{ name: "user_id", typeSql: "TEXT REFERENCES users(id)" },
					{ name: "role", typeSql: memberRole },
				],
				dialect,
				{ columns: ["org_id", "user_id"] },
			),
			createIndex("main", "memberships", "memberships_user", ["user_id", "org_id"], dialect),
		],
	},
	{
		id: 2,
		parentId: 1,
		operations: [
			createTable(
				"main",
				"credentials",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "user_id", typeSql: "TEXT REFERENCES users(id)" },
					{ name: "data", typeSql: "TEXT" },
					{ name: "label", typeSql: "TEXT" },
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			createIndex("main", "credentials", "credentials_user", ["user_id"], dialect),
			createTable(
				"main",
				"sessions",
				[
					{ name: "hash", typeSql: "TEXT", nullable: true },
					{ name: "user_id", typeSql: "TEXT REFERENCES users(id)" },
					{ name: "auth_at", typeSql: "INTEGER" },
					{ name: "expires_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["hash"] },
			),
			createTable(
				"main",
				"invitations",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "token_hash", typeSql: "TEXT UNIQUE" },
					{ name: "handle", typeSql: "TEXT" },
					{ name: "org_id", typeSql: "TEXT REFERENCES organizations(id)", nullable: true },
					{ name: "role", typeSql: memberRole },
					{ name: "purpose", typeSql: "TEXT CHECK(purpose IN ('invite','recover'))" },
					{ name: "user_id", typeSql: "TEXT REFERENCES users(id)", nullable: true },
					{ name: "expires_at", typeSql: "INTEGER" },
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			createTable(
				"main",
				"challenges",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "challenge", typeSql: "TEXT" },
					{ name: "purpose", typeSql: "TEXT" },
					{ name: "user_id", typeSql: "TEXT", nullable: true },
					{ name: "invitation_id", typeSql: "TEXT", nullable: true },
					{ name: "handle", typeSql: "TEXT", nullable: true },
					{ name: "session_hash", typeSql: "TEXT", nullable: true },
					{ name: "origin", typeSql: "TEXT" },
					{ name: "expires_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
		],
	},
	{
		id: 3,
		parentId: 2,
		operations: [
			createTable(
				"main",
				"domains",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "org_id", typeSql: "TEXT REFERENCES organizations(id)" },
					{ name: "name", typeSql: "TEXT" },
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			rawSql({
				id: "index.domains.domains_org_name",
				label: "Make domain names unique within an organization",
				execute: [{ sql: "CREATE UNIQUE INDEX domains_org_name ON domains(org_id,name)" }],
				postcheck: [
					{
						sql: `SELECT EXISTS (
						SELECT 1 FROM pragma_index_list('domains')
						WHERE name='domains_org_name' AND "unique"=1
					)`,
					},
				],
			}),
			createTable(
				"main",
				"api_keys",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "org_id", typeSql: "TEXT REFERENCES organizations(id)" },
					{ name: "name", typeSql: "TEXT" },
					{ name: "hash", typeSql: "TEXT UNIQUE" },
					{ name: "prefix", typeSql: "TEXT" },
					{
						name: "permission",
						typeSql: "TEXT CHECK(permission IN ('full_access','sending_access'))",
					},
					{
						name: "domain_id",
						typeSql:
							"TEXT REFERENCES domains(id) CHECK(permission != 'full_access' OR domain_id IS NULL)",
						nullable: true,
					},
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			createIndex("main", "api_keys", "api_keys_org", ["org_id", "id"], dialect),
		],
	},
	{
		id: 4,
		parentId: 3,
		operations: [
			createTable(
				"main",
				"emails",
				[
					{ name: "id", typeSql: "TEXT", nullable: true },
					{ name: "org_id", typeSql: "TEXT REFERENCES organizations(id)" },
					{ name: "domain_id", typeSql: "TEXT" },
					{ name: "credential_id", typeSql: "TEXT" },
					{ name: "metadata", typeSql: "TEXT" },
					{
						name: "status",
						typeSql: "TEXT CHECK(status IN ('processing','sent','failed','uncertain'))",
					},
					{ name: "message_id", typeSql: "TEXT", nullable: true },
					{ name: "error", typeSql: "TEXT", nullable: true },
					{ name: "body_chunks", typeSql: "INTEGER CHECK(body_chunks > 0)" },
					{ name: "created_at", typeSql: "INTEGER" },
					{ name: "expires_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["id"] },
			),
			rawSql({
				id: "index.emails.emails_org_time",
				label: "Index email history in descending time and ID order",
				execute: [
					{
						sql: "CREATE INDEX emails_org_time ON emails(org_id,created_at DESC,id DESC)",
					},
				],
				postcheck: [
					{
						sql: `SELECT COUNT(*) = 3 FROM pragma_index_xinfo('emails_org_time')
						WHERE (seqno=0 AND name='org_id' AND "desc"=0)
						   OR (seqno=1 AND name='created_at' AND "desc"=1)
						   OR (seqno=2 AND name='id' AND "desc"=1)`,
					},
				],
			}),
			createIndex("main", "emails", "emails_expiry", ["expires_at"], dialect),
			createTable(
				"main",
				"email_body_chunks",
				[
					{ name: "email_id", typeSql: "TEXT REFERENCES emails(id) ON DELETE CASCADE" },
					{ name: "position", typeSql: "INTEGER CHECK(position >= 0)" },
					{ name: "content", typeSql: "TEXT CHECK(length(CAST(content AS BLOB)) <= 786432)" },
				],
				dialect,
				{ columns: ["email_id", "position"] },
			),
		],
	},
	{
		id: 5,
		parentId: 4,
		operations: [
			createTable(
				"main",
				"idempotency",
				[
					{ name: "scope", typeSql: "TEXT", nullable: true },
					{ name: "fingerprint", typeSql: "TEXT" },
					{ name: "state", typeSql: "TEXT CHECK(state IN ('processing','complete'))" },
					{ name: "response", typeSql: "TEXT", nullable: true },
					{ name: "status_code", typeSql: "INTEGER", nullable: true },
					{ name: "created_at", typeSql: "INTEGER" },
					{ name: "expires_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["scope"] },
			),
			createTable(
				"main",
				"rate_limits",
				[
					{ name: "key", typeSql: "TEXT", nullable: true },
					{ name: "count", typeSql: "INTEGER" },
					{ name: "expires_at", typeSql: "INTEGER" },
				],
				dialect,
				{ columns: ["key"] },
			),
			createTable(
				"main",
				"audit",
				[
					{ name: "id", typeSql: "INTEGER PRIMARY KEY AUTOINCREMENT", nullable: true },
					{ name: "org_id", typeSql: "TEXT", nullable: true },
					{ name: "actor_id", typeSql: "TEXT" },
					{ name: "action", typeSql: "TEXT" },
					{ name: "target_id", typeSql: "TEXT" },
					{ name: "created_at", typeSql: "INTEGER" },
				],
				dialect,
			),
			createIndex("main", "audit", "audit_org", ["org_id", "created_at"], dialect),
		],
	},
	{
		id: 6,
		parentId: 5,
		operations: [
			createTable(
				"main",
				"revision",
				[
					{ name: "id", typeSql: "INTEGER CHECK(id=1)", nullable: true },
					{ name: "value", typeSql: "INTEGER CHECK(value>=0)" },
				],
				dialect,
				{ columns: ["id"] },
			),
			rawSql({
				id: "seed.revision",
				label: "Initialize the authorization revision counter",
				execute: [{ sql: "INSERT INTO revision (id, value) VALUES (1, 0)" }],
				postcheck: [{ sql: "SELECT EXISTS (SELECT 1 FROM revision WHERE id=1 AND value=0)" }],
			}),
		],
	},
];
