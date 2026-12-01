// Who may see and change what, in one place. Procedures and stores call these instead
// of comparing ids themselves, so a rule changes here only (groups, sharing...).
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/auth/sessions.ts";

export const isAdmin = (user: SessionUser | null): boolean => user?.role === "admin";

/**
 * The todos `viewer` may see and change, as a condition on the `todos` table: their own,
 * every todo for an admin (including those without an owner), none for a visitor.
 * Use it inside the query, so checking and acting are one statement:
 * `update todos ... where id = ${id} and ${todosVisibleTo(db, viewer)}`.
 */
export function todosVisibleTo(db: SQL, viewer: SessionUser | null): SQL.Query<unknown> {
    if (!viewer) {
        return db`false`;
    }
    if (isAdmin(viewer)) {
        return db`true`;
    }
    return db`owner_id = ${viewer.id}`;
}

/**
 * The tags of a viewer's todo list. An admin's follows every change; a user's only
 * changes to their own todos, so nobody learns when someone else's change.
 */
export function todoListTags(viewer: SessionUser | null): string[] {
    if (!viewer) {
        return [];
    }
    return isAdmin(viewer) ? ["todos:all"] : [`todos:owner:${viewer.id}`];
}

/** What a change to a todo invalidates: its own page, its owner's list, and the admins' list. */
export function todoChangeTags(todo: { id: number; ownerId: number | null }): string[] {
    const tags = ["todos:all", `todo:${todo.id}`];
    if (todo.ownerId !== null) {
        tags.push(`todos:owner:${todo.ownerId}`);
    }
    return tags;
}
