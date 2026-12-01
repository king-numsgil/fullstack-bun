// Shared by the server and the browser: keep this file free of server code.

/**
 * What a user may do beyond their own data. The `users.role` column checks the same list
 * (db/migrations/0003_owners_and_roles.sql): add a role in both places.
 */
export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (value: unknown): value is Role => ROLES.some((role) => role === value);
