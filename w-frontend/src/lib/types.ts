export type InvitationLink = {
	token: string;
	purpose: string;
	handle: string;
	organization: string | null;
	existing: boolean;
};
export type Domain = { object: string; id: string; name: string; created_at: string };
export type Key = {
	id: string;
	name: string;
	prefix: string;
	permission: string;
	domain_id: string | null;
	created_at: number;
};
export type Member = { id: string; handle: string; role: "owner" | "admin" | "member" };
export type Invitation = { id: string; handle: string; role: string; expires_at: number };
export type Email = {
	id: string;
	from: string;
	to: string[];
	cc: string[];
	bcc: string[];
	reply_to: string[];
	subject: string;
	created_at: string;
	message_id: string;
	html?: string | null;
	text?: string | null;
	tags: { name: string; value: string }[];
	attachments: { filename: string; content_type: string }[];
	cdfsend: { status: string; error: { message: string } | null };
};
export type Page<T> = { data: T[]; has_more: boolean };
