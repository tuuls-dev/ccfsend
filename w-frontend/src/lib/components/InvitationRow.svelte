<script lang="ts">
	import type { Invitation } from "../types.ts";
	import { requestJson } from "../api.ts";
	import { createMutation } from "../mutation.svelte.ts";
	import { refreshSession } from "../session.svelte.ts";
	import MutationFeedback from "./MutationFeedback.svelte";

	let { invitation, orgId }: { invitation: Invitation; orgId: string } = $props();
	const revokeInvitationMutation = createMutation({
		request: (input: { orgId: string; id: string }) =>
			requestJson(`/api/orgs/${input.orgId}/invitations/${input.id}`, "DELETE"),
		onSuccess: refreshSession,
	});
</script>

<div class="resource-row">
	<div class="resource-description">
		<strong>{invitation.handle}</strong>
		<p class="muted">
			{invitation.role} · Expires {new Date(invitation.expires_at).toLocaleString()}
		</p>
		<MutationFeedback mutation={revokeInvitationMutation} />
	</div>
	<button
		class="danger-quiet"
		disabled={revokeInvitationMutation.blocked || revokeInvitationMutation.succeeded}
		onclick={() => revokeInvitationMutation.submit({ orgId, id: invitation.id })}>Revoke</button>
</div>
