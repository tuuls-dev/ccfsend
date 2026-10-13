<script lang="ts">
	import type { Snippet } from "svelte";
	import { requestJson } from "../api.ts";
	import { createMutation } from "../mutation.svelte.ts";
	import { refreshSession } from "../session.svelte.ts";
	import Dialog from "./Dialog.svelte";
	import MutationFeedback from "./MutationFeedback.svelte";

	let {
		path,
		title,
		label,
		onclose,
		children,
	}: {
		path: string;
		title: string;
		label: string;
		onclose: () => void;
		children: Snippet;
	} = $props();
	const removeResourceMutation = createMutation({
		request: (target: string) => requestJson(target, "DELETE"),
		onSuccess: async (_result, _input, isCurrent) => {
			await refreshSession();
			if (isCurrent()) onclose();
		},
	});
</script>

<Dialog {title} busy={removeResourceMutation.pending} {onclose}>
	{@render children()}
	<MutationFeedback mutation={removeResourceMutation} />
	<div class="actions">
		<button disabled={removeResourceMutation.pending} onclick={onclose}>Cancel</button>
		<button
			class="danger"
			disabled={removeResourceMutation.blocked || removeResourceMutation.succeeded}
			onclick={() => removeResourceMutation.submit(path)}>{label}</button>
	</div>
</Dialog>
