<script lang="ts">
	import type { Snippet } from "svelte";
	import { manageDialogFocus } from "../dialog.ts";

	let {
		title,
		busy = false,
		closeLabel = "Close dialog",
		onclose,
		children,
	}: {
		title: string;
		busy?: boolean;
		closeLabel?: string;
		onclose: () => void;
		children: Snippet;
	} = $props();
	const titleId = crypto.randomUUID();
</script>

<div class="overlay">
	<div
		class="dialog small"
		role="dialog"
		aria-modal="true"
		aria-labelledby={titleId}
		tabindex="-1"
		use:manageDialogFocus={() => {
			if (!busy) onclose();
		}}>
		<div class="section-heading">
			<div><h2 id={titleId}>{title}</h2></div>
			<button aria-label={closeLabel} disabled={busy} onclick={onclose}>×</button>
		</div>
		{@render children()}
	</div>
</div>
