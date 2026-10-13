<script lang="ts">
	import type { Page, Email } from "../lib/types.ts";
	import { requestJson } from "../lib/api.ts";
	import EmailHistory from "../lib/components/EmailHistory.svelte";

	import { session } from "../lib/session.svelte.ts";
	import { openEmailDetails, openEmailComposer } from "../lib/email-dialogs.svelte.ts";
	let result = $derived(
		(await requestJson(`/api/orgs/${session.organization?.id}/emails?limit=20`)) as Page<Email>,
	);

	async function loadMoreEmails() {
		const previous = result;
		const after = previous.data.at(-1)?.id ?? "";
		const cursor = encodeURIComponent(after);
		const next = (await requestJson(
			`/api/orgs/${session.organization?.id}/emails?limit=20&after=${cursor}`,
		)) as typeof result;

		if (result === previous) {
			result = { data: previous.data.concat(next.data), has_more: next.has_more };
		}
	}
</script>

<EmailHistory
	emails={result.data}
	hasMore={result.has_more}
	canManage={session.canManage}
	onmore={loadMoreEmails}
	onopen={openEmailDetails}
	oncompose={openEmailComposer} />
