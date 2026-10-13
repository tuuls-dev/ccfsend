<script lang="ts">
	import {
		requestJson,
		registerPasskey,
		authenticateWithPasskey,
		getErrorMessage,
	} from "../lib/api.ts";

	let {
		onready,
		status,
		invitation,
	}: {
		onready: () => Promise<void>;
		status: { bootstrapped: boolean };
		invitation: {
			token: string;
			purpose: string;
			handle: string;
			organization: string | null;
			existing: boolean;
		} | null;
	} = $props();
	let handle = $state("");
	$effect(() => {
		if (invitation) handle = invitation.handle;
	});
	let busy = $state(false);
	let error = $state("");
	const setup = $derived.by(() => !status.bootstrapped && !invitation);
	const heading = $derived.by(() => {
		if (setup) return "Create instance owner";
		return "Sign in";
	});
	const submitLabel = $derived.by(() => {
		if (busy) return "Waiting for your passkey…";
		if (setup) return "Create instance owner ↗";
		if (invitation?.purpose === "recover") return "Restore with a passkey ↗";
		if (invitation && !invitation.existing) return "Join with a passkey ↗";
		return "Continue with a passkey ↗";
	});

	async function submitAccountAccessForm() {
		busy = true;
		error = "";

		try {
			if (setup) {
				await registerPasskey({ purpose: "bootstrap", handle });
			} else if (invitation && (!invitation.existing || invitation.purpose === "recover")) {
				await registerPasskey({ purpose: invitation.purpose, token: invitation.token });
			} else {
				await authenticateWithPasskey(handle);

				if (invitation) {
					await requestJson("/api/invitations/accept", "POST", { token: invitation.token });
				}
			}

			await onready();
		} catch (cause) {
			error = getErrorMessage(cause);
		} finally {
			busy = false;
		}
	}
</script>

<main class="entry">
	<section class="entry-form">
		<div class="entry-card">
			<div class="entry-brand"><span class="brand-mark">↗</span> ccfsend</div>
			<h2>{heading}</h2>
			{#if invitation}<div class="callout">
					{invitation.purpose === "recover"
						? "Restore your account with a new passkey."
						: `You're invited to ${invitation.organization ?? "ccfsend"}.`}
				</div>{/if}
			<form
				onsubmit={(event) => {
					event.preventDefault();
					submitAccountAccessForm();
				}}>
				<label
					>Account handle<input
						required
						autocomplete="username webauthn"
						bind:value={handle}
						disabled={Boolean(invitation)}
						placeholder="you@example.com" /></label>
				{#if error}<p class="error" role="alert">{error}</p>{/if}
				<button class="primary wide" disabled={busy}>{submitLabel}</button>
			</form>
		</div>
	</section>
</main>
