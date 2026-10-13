import type { AppBindings } from "../types.ts";
import { fail, parseValidatedInput } from "./http.ts";
import { id, label } from "@ccfsend/shared-libs/schema.ts";
import { prepareStatement } from "../storage/db.ts";

const tables = {
	domains: "id,name,org_id,created_at",
	api_keys: "id,name,prefix,permission,domain_id,created_at",
	emails: "*",
};

function parsePaginationParameters(url: URL) {
	const requestedLimit = url.searchParams.get("limit") ?? 20;
	const limit = Number(requestedLimit);

	if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
		fail(422, "validation_error", "limit must be 1–100");
	}

	const after = url.searchParams.get("after");
	const before = url.searchParams.get("before");
	if (after && before) fail(422, "validation_error", "Use after or before, not both");
	const direction = before ? "ASC" : "DESC";
	return {
		limit,
		cursor: after ?? before,
		before: Boolean(before),
		direction,
	};
}

function buildBasePredicate(orgId: string, table: keyof typeof tables, url: URL) {
	const values = [orgId] as (string | number | null)[];
	let predicate = "org_id=?";

	if (table === "emails") {
		predicate += " AND expires_at>?";
		values.push(Date.now());
		const filter = url.searchParams.get("status");

		if (filter) {
			parseValidatedInput(label, filter);
			predicate += " AND status=?";
			values.push(filter);
		}
	}

	return { values, predicate };
}

async function buildCursorPredicate(
	env: AppBindings,
	orgId: string,
	table: keyof typeof tables,
	options: ReturnType<typeof parsePaginationParameters>,
) {
	if (!options.cursor) return { sql: "", values: [] as (string | number | null)[] };
	const cursorId = parseValidatedInput(id, options.cursor);
	const row = (await prepareStatement(
		env,
		`SELECT created_at FROM ${table} WHERE org_id=? AND id=?`,
		orgId,
		cursorId,
	).first()) as { created_at: number } | null;
	if (!row) fail(422, "validation_error", "Invalid cursor");
	const operator = options.before ? ">" : "<";
	return { sql: ` AND (created_at,id) ${operator} (?,?)`, values: [row.created_at, cursorId] };
}

export async function listPage(
	env: AppBindings,
	orgId: string,
	table: keyof typeof tables,
	url: URL,
) {
	const options = parsePaginationParameters(url);
	const base = buildBasePredicate(orgId, table, url);
	const cursor = await buildCursorPredicate(env, orgId, table, options);
	const predicate = base.predicate + cursor.sql;
	const fetchLimit = options.limit + 1;
	const values = base.values.concat(cursor.values, fetchLimit);
	const direction = options.direction;
	const result = await prepareStatement(
		env,
		`SELECT ${tables[table]} FROM ${table} WHERE ${predicate} ORDER BY created_at ${direction},id ${direction} LIMIT ?`,
		...values,
	).all();
	const rows = result.results.slice(0, options.limit);
	if (options.before) rows.reverse();
	return { object: "list", has_more: result.results.length > options.limit, data: rows };
}
