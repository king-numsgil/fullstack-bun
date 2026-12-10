// Who may see and change what, in one place. Stores call these instead of comparing ids
// and roles themselves, so a rule changes here only.
//
// Spaces are private to their members, whatever someone's site role: a site admin manages
// accounts, not other people's notes. In a space:
// - owner: everything, including its members (exactly one per space).
// - editor: reads and writes every note.
// - reader: reads the notes whose visibility lets them: `members`, or `shared` with them.
// Whatever a caller may not see is NOT_FOUND, so a note's existence never leaks.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import type { Ulid } from "./ulid.ts";

export const SPACE_ROLES = ["owner", "editor", "reader"] as const;
export type SpaceRole = (typeof SPACE_ROLES)[number];

export const VISIBILITIES = ["private", "members", "shared"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const canEdit = (role: SpaceRole): boolean => role === "owner" || role === "editor";

/** The caller's role in a space, or null when they are not a member. */
export async function spaceRole(db: SQL, spaceId: Ulid, viewer: SessionUser): Promise<SpaceRole | null> {
    const [row] = await db<{ role: SpaceRole }[]>`
        select role from space_members where space_id = ${spaceId} and user_id = ${viewer.id}`;
    return row?.role ?? null;
}

/**
 * The caller's role in a space, if it is one of `allowed`. A space they are not in is
 * NOT_FOUND; one where their role is too low is FORBIDDEN (they know it exists).
 */
export async function requireRole(
    db: SQL,
    spaceId: Ulid,
    viewer: SessionUser,
    allowed: readonly SpaceRole[] = SPACE_ROLES,
): Promise<SpaceRole> {
    const role = await spaceRole(db, spaceId, viewer);
    if (!role) {
        throw new RpcError("NOT_FOUND", `No space ${spaceId}`);
    }
    if (!allowed.includes(role)) {
        throw new RpcError("FORBIDDEN", `Your role in this space (${role}) cannot do that`);
    }
    return role;
}

/**
 * The notes `viewer` may read, as a condition on the `notes` table (the query must name
 * it `notes`). Use it inside the query, so checking and reading are one statement.
 */
export function notesVisibleTo(db: SQL, viewer: SessionUser): SQL.Query<unknown> {
    return db`exists (
        select 1 from space_members m
        where m.space_id = notes.space_id and m.user_id = ${viewer.id}
            and (m.role <> 'reader'
                or notes.visibility = 'members'
                or (notes.visibility = 'shared' and exists (
                    select 1 from note_shares s where s.note_id = notes.id and s.user_id = ${viewer.id}))))`;
}

/** The notes `viewer` may change: every note of a space where they are owner or editor. */
export function notesEditableBy(db: SQL, viewer: SessionUser): SQL.Query<unknown> {
    return db`exists (
        select 1 from space_members m
        where m.space_id = notes.space_id and m.user_id = ${viewer.id} and m.role <> 'reader')`;
}

// Live queries. Everything inside a space refetches on any change in it, which is cheap at
// a person's scale. A tag only says "something changed", never what.

/** Everything shown from inside a space: its notes, tree, members. */
export const spaceTag = (spaceId: Ulid): string => `space:${spaceId}`;

/** A user's list of spaces. */
export const userSpacesTag = (userId: number): string => `spaces:user:${userId}`;

// Renders (image generation) are their maker's alone: the Gallery is theirs, and a note
// shows one only in a space its maker owns (`renderShownIn`).

/** A user's Gallery: their calls and renders. */
export const userRendersTag = (userId: number): string => `renders:user:${userId}`;

/**
 * Whether a note of `spaceId` shows renders of `makerId`: only in spaces the maker owns.
 * Anyone else's ![[render:...]] there shows the placeholder.
 */
export function renderShownIn(db: SQL, spaceId: Ulid): SQL.Query<unknown> {
    return db`exists (
        select 1 from space_members m
        where m.space_id = ${spaceId} and m.user_id = generations.user_id and m.role = 'owner')`;
}
