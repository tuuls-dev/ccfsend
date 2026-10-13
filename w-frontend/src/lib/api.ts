import type {
	PublicKeyCredentialRequestOptionsJSON,
	PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

export class RequestFailure extends Error {
	declare status: number;
	constructor(status: number, name: string, message: string) {
		super(message);
		this.status = status;
		this.name = name;
	}
}

export async function requestJson<T = unknown>(
	path: string,
	method: string = "GET",
	body?: unknown,
	headers: Record<string, string> = {},
): Promise<T> {
	const options: RequestInit = {
		method,
		credentials: "same-origin",
		cache: "no-store",
		headers: Object.assign({ "Content-Type": "application/json" }, headers),
	};
	if (body !== undefined && method !== "GET") options.body = JSON.stringify(body);
	const url = new URL(path, location.origin);
	const response = await fetch(url, options);
	const data = await response.json();

	if (!response.ok) {
		const failure = data as { name: string; message?: string };
		const message = failure.message ?? "Request failed";
		throw new RequestFailure(response.status, failure.name, message);
	}

	return data as T;
}

export async function authenticateWithPasskey(handle: string) {
	const result = (await requestJson("/api/auth/login/options", "POST", { handle })) as {
		ceremonyId: string;
		options: PublicKeyCredentialRequestOptionsJSON;
	};
	const optionsJSON = Object.assign({}, result.options, { rpId: location.hostname });
	const credential = await startAuthentication({ optionsJSON });
	await requestJson("/api/auth/login/verify", "POST", {
		ceremonyId: result.ceremonyId,
		credential,
	});
}

export async function registerPasskey(
	input: Record<string, unknown>,
	label: string = "My passkey",
) {
	const result = (await requestJson("/api/auth/register/options", "POST", input)) as {
		ceremonyId: string;
		options: PublicKeyCredentialCreationOptionsJSON;
	};
	const rp = Object.assign({}, result.options.rp, { id: location.hostname });
	const optionsJSON = Object.assign({}, result.options, { rp });
	const credential = await startRegistration({ optionsJSON });
	await requestJson("/api/auth/register/verify", "POST", {
		ceremonyId: result.ceremonyId,
		credential,
		label,
	});
}

export function getErrorMessage(error: unknown) {
	if (error instanceof Error) return error.message;
	return "Something went wrong";
}
