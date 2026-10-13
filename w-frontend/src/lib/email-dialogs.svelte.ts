export const emailDialogs = $state({ emailId: "", composing: false });

export function openEmailDetails(id: string) {
	emailDialogs.composing = false;
	emailDialogs.emailId = id;
}

export function openEmailComposer() {
	emailDialogs.emailId = "";
	emailDialogs.composing = true;
}

export function closeEmailDialogs() {
	emailDialogs.emailId = "";
	emailDialogs.composing = false;
}
