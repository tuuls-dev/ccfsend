import { createDatabaseBindings } from "./storage/turso.ts";
import app from "./app.ts";
import { runRetentionMaintenance } from "./storage/cleanup.ts";

const worker = {
	fetch(request: Request, env: Env) {
		return app.fetch(request, createDatabaseBindings(env));
	},

	async scheduled(_controller: ScheduledController, env: Env) {
		await runRetentionMaintenance(createDatabaseBindings(env));
	},
} satisfies ExportedHandler<Env>;

export default worker;
