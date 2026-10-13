export type User = { id: string; handle: string; is_operator: number; created_at: number };
export type Organization = {
	id: string;
	name: string;
	created_at: number;
	role?: "owner" | "admin" | "member";
};
export type Me = {
	user: User;
	organizations: Organization[];
	credentials: { id: string; label: string; created_at: number }[];
};
