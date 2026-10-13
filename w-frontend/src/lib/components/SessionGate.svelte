<script lang="ts">
	import type { Snippet } from "svelte";
	import type { Me } from "@ccfsend/shared-libs/account.ts";
	import { onMount } from "svelte";
	import { session, initializeSession, completeSignIn } from "../session.svelte.ts";
	import Entry from "../../pages/Entry.svelte";

	let { children }: { children: Snippet<[Me]> } = $props();

	onMount(() => {
		void initializeSession();
		const handleHashChange = () => void initializeSession();
		window.addEventListener("hashchange", handleHashChange);
		return () => window.removeEventListener("hashchange", handleHashChange);
	});
</script>

{#if !session.ready}
	<main class="loading">
		<span class="brand-mark">↗</span>
		<p>Opening ccfsend…</p>
	</main>
{:else if !session.current}
	{#if session.error}<div class="global-error" role="alert">{session.error}</div>{/if}
	<Entry status={session.status} invitation={session.invitation} onready={completeSignIn} />
{:else}
	{@render children(session.current)}
{/if}
