<script lang="ts">
	import AsyncButton from "./AsyncButton.svelte";

	let { value }: { value: string } = $props();
</script>

<AsyncButton onclick={() => navigator.clipboard.writeText(value)}>Copy</AsyncButton>
