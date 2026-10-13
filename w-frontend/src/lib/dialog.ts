/** Keep focus inside an open dialog and restore the invoking control on close. */
export function manageDialogFocus(node: HTMLElement, close: () => void) {
	const previousFocus = document.activeElement;
	const overlay = node.parentElement;
	const adjacentElements = overlay?.parentElement?.children ?? [];
	const siblings = Array.from(adjacentElements).filter(
		(element) => element !== overlay && element instanceof HTMLElement,
	);
	const inertStates = siblings.map((element) => ({
		element: element as HTMLElement,
		inert: (element as HTMLElement).inert,
	}));
	for (const state of inertStates) state.element.inert = true;

	function getFocusableControls() {
		return Array.from(
			node.querySelectorAll(
				"button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']",
			),
		).filter((element) => element instanceof HTMLElement);
	}

	queueMicrotask(() => {
		const first = getFocusableControls()[0] as HTMLElement | undefined;
		(first ?? node).focus();
	});

	function handleDialogKeydown(event: KeyboardEvent) {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}

		if (event.key !== "Tab") return;
		const available = getFocusableControls();
		const first = available[0] as HTMLElement | undefined;
		const last = available.at(-1) as HTMLElement | undefined;

		if (!first || !last) {
			event.preventDefault();
			return;
		}

		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		}

		if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	node.addEventListener("keydown", handleDialogKeydown);
	return {
		destroy() {
			node.removeEventListener("keydown", handleDialogKeydown);
			for (const state of inertStates) state.element.inert = state.inert;
			if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
		},
	};
}
