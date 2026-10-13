import { onDestroy, untrack } from "svelte";
import { authenticateWithPasskey, getErrorMessage, RequestFailure } from "./api.ts";
import { route } from "./router.ts";
import { session, expireSession } from "./session.svelte.ts";

/** A component-owned mutation, not a scheduler. Request inputs must be plain data.
Only request() is eligible for a passkey retry; onSuccess() is never replayed. */
export function createMutation<Input, Result>({
	request,
	onSuccess,
}: {
	request: (input: Input) => Promise<Result>;
	onSuccess?: (result: Result, input: Input, isCurrent: () => boolean) => void | Promise<void>;
}) {
	const state = $state({
		pending: false,
		succeeded: false,
		error: "",
		refreshError: "",
		needsVerification: false,
	});
	type Attempt = { input: Input; generation: number; handle: string; isCurrent: () => boolean };

	let attempt: Attempt | null = null;
	let alive = true;
	let revision = 0;
	let context = buildMutationContextKey();

	function buildMutationContextKey() {
		return `${session.generation}:${session.current?.user.id}:${session.orgId}:${route.pathname}`;
	}

	function invalidateAttempt() {
		revision += 1;
		attempt = null;
		state.pending = false;
		state.succeeded = false;
		state.needsVerification = false;
		state.error = "";
		state.refreshError = "";
	}

	$effect(() => {
		const next = buildMutationContextKey();
		if (next === context) return;
		context = next;
		untrack(invalidateAttempt);
	});

	onDestroy(() => {
		alive = false;
		invalidateAttempt();
	});

	function handleRequestFailure(cause: unknown, current: Attempt) {
		if (cause instanceof RequestFailure && cause.status === 401) {
			expireSession(current.generation);
		}

		if (!current.isCurrent()) return;
		if (cause instanceof RequestFailure && cause.name === "reauthentication_required") {
			state.needsVerification = true;
		} else state.error = getErrorMessage(cause);
	}

	async function executeMutationAttempt(current: Attempt) {
		state.needsVerification = false;
		let result;

		try {
			result = await request(current.input);
		} catch (cause) {
			handleRequestFailure(cause, current);
			return;
		}

		if (!current.isCurrent()) return;
		attempt = null;
		state.succeeded = true;

		try {
			await onSuccess?.(result, current.input, current.isCurrent);
		} catch (cause) {
			if (cause instanceof RequestFailure && cause.status === 401) {
				expireSession(current.generation);
			}

			if (current.isCurrent()) state.refreshError = getErrorMessage(cause);
		}
	}

	async function submit(input: Input) {
		if (state.pending || state.needsVerification || !alive) return;
		const key = buildMutationContextKey();
		const version = ++revision;
		const current = {
			input: structuredClone($state.snapshot(input)) as Input,
			generation: session.generation,
			handle: session.current?.user.handle ?? "",
			isCurrent: () => alive && revision === version && buildMutationContextKey() === key,
		};
		attempt = current;
		state.pending = true;
		state.succeeded = false;
		state.error = "";
		state.refreshError = "";

		try {
			await executeMutationAttempt(current);
		} finally {
			if (current.isCurrent()) state.pending = false;
		}
	}

	async function reauthenticateAndRetry() {
		const current = attempt;
		if (!current?.isCurrent() || state.pending || !state.needsVerification) return;
		state.pending = true;
		state.error = "";

		try {
			await authenticateWithPasskey(current.handle);
			if (current.isCurrent()) await executeMutationAttempt(current);
		} catch (cause) {
			handleRequestFailure(cause, current);
		} finally {
			if (current.isCurrent()) state.pending = false;
		}
	}

	return {
		get pending() {
			return state.pending;
		},
		get succeeded() {
			return state.succeeded;
		},
		get blocked() {
			return state.pending || state.needsVerification;
		},
		get error() {
			return state.error;
		},
		get refreshError() {
			return state.refreshError;
		},
		get needsVerification() {
			return state.needsVerification;
		},
		submit,
		reauthenticateAndRetry,
		cancelVerification() {
			if (!state.pending) invalidateAttempt();
		},
	};
}
