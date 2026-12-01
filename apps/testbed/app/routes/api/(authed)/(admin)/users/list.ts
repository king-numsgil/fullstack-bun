import type { Role } from "@numsgil/framework/auth/roles.ts";
import { admin } from "@/server/procedures.ts";

export interface UserSummary {
    id: number;
    username: string;
    role: Role;
    createdAt: Date;
}

/** `rpc.api.users.list()`: every user, for admins (the "Manage users" page). */
export default admin.query({
    tags: ["users"],
    handler: async (ctx): Promise<UserSummary[]> =>
        await ctx.db<UserSummary[]>`select id, username, role, created_at as "createdAt" from users order by id`,
});
