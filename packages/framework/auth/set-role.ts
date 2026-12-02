#!/usr/bin/env bun
// Gives a user a role: `bun run set-role <username> <role>`. Roles are not changed from
// the UI, so the first admin is made here.
import { SQL } from "bun";
import { isRole, ROLES, type Role } from "./roles.ts";

/**
 * Sets the role of the user named `username` (any case). Resolves with false if there is
 * no such user. Open WebSockets keep the role they opened with until they reconnect; HTTP
 * calls see the new role at once.
 */
export async function setRole(db: SQL, username: string, role: Role): Promise<boolean> {
    const rows = await db`update users set role = ${role} where lower(username) = lower(${username}) returning id`;
    return rows.length > 0;
}

if (import.meta.main) {
    const [username, role] = process.argv.slice(2);
    if (!username || !isRole(role)) {
        console.error(`Usage: bun run set-role <username> <${ROLES.join(" | ")}>`);
        process.exit(1);
    }
    // DATABASE_URL when set (production), the dev server's local database otherwise.
    let db: SQL;
    let stop = async (): Promise<void> => undefined;
    if (process.env.DATABASE_URL) {
        db = new SQL(process.env.DATABASE_URL, { max: 1 });
    } else {
        const { startDevDatabase } = await import("../db/dev.ts");
        const dev = await startDevDatabase();
        db = dev.db;
        stop = () => dev.local.stop();
    }
    const found = await setRole(db, username, role);
    console.log(found ? `${username} is now ${role}` : `No user named ${username}`);
    await db.close();
    await stop();
    process.exit(found ? 0 : 1);
}
