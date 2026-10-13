<script lang="ts">
	import type { Snippet } from "svelte";
	import { untrack } from "svelte";
	import { navigate, route } from "../router.ts";
	import { session, signOut } from "../session.svelte.ts";
	import { getErrorMessage } from "../api.ts";
	import { closeEmailDialogs } from "../email-dialogs.svelte.ts";
	import SessionGate from "./SessionGate.svelte";
	import PageLayout from "./PageLayout.svelte";
	import RouteView from "./RouteView.svelte";
	import InvitationBanner from "./InvitationBanner.svelte";
	import EmailDialogs from "./EmailDialogs.svelte";

	let { children: routeContent }: { children: Snippet } = $props();
	const orgId = $derived(session.orgId);
	const generation = $derived(session.generation);
	let navigationError = $state("");
	const page = $derived.by(() => {
		if (route.pathname === "/") return "overview";
		return route.pathname.split("/").at(-1) ?? "";
	});

	$effect(() => {
		void route.pathname;
		void orgId;
		void generation;
		untrack(() => {
			navigationError = "";
			closeEmailDialogs();
		});
	});

	async function selectOrganization(id: string) {
		try {
			await navigate("/", { search: { org: id } });
		} catch (cause) {
			navigationError = getErrorMessage(cause);
		}
	}
</script>

<SessionGate>
	{#snippet children(current)}
		<PageLayout
			{current}
			{orgId}
			organization={session.organization}
			{page}
			onselectorg={selectOrganization}
			onsignout={signOut}>
			{#if navigationError}<p class="error" role="alert">{navigationError}</p>{/if}
			<InvitationBanner />
			<EmailDialogs />
			<RouteView>{@render routeContent()}</RouteView>
		</PageLayout>
	{/snippet}
</SessionGate>
