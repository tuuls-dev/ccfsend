<script lang="ts">
	import type { Email } from "../types.ts";
	import { requestJson } from "../api.ts";
	import EmailDetail from "./EmailDetail.svelte";

	let { orgId, id, onclose }: { orgId: string; id: string; onclose: () => void } = $props();
	let email = $derived((await requestJson(`/api/orgs/${orgId}/emails/${id}`)) as Email);
</script>

<EmailDetail {email} {onclose} />
