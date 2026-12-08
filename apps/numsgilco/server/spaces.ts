// Spaces and their members. Each function takes the database to use (`ctx.db`, or a
// transaction) and who is asking; what they may do comes from policies.ts.
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { renderMarkdown } from "./markdown.ts";
import { loadRenderData } from "./render.ts";
import { linkResolver } from "./notes.ts";
import { canEdit, requireRole, type SpaceRole } from "./policies.ts";
import type { Storage } from "./storage.ts";
import { ulid, ulidSchema, type Ulid } from "./ulid.ts";

export interface Space {
    id: Ulid;
    name: string;
    /** The caller's role in it. */
    role: SpaceRole;
}

/** A space as its front page shows it, to this caller. */
export interface SpaceDetail extends Space {
    /** The description, rendered for this caller like a note's text (links included). */
    html: string;
    /** For the owner only, who edits it, null for the others: the Markdown. */
    description: string | null;
}

/** How much deleting a space would take with it. */
export interface SpaceDeletion {
    notes: number;
    /** Saved versions of its notes, trashed ones' included. */
    versions: number;
    /** Notes in its trash. */
    trashed: number;
    /** Uploaded files. */
    files: number;
    /** Members other than the owner, who lose it. */
    members: number;
}

export interface Member {
    userId: number;
    username: string;
    role: SpaceRole;
}

export const spaceId = ulidSchema;
export const spaceName = z
    .string()
    .trim()
    .min(1)
    .max(200)
    // A space is a folder for the MCP tools: these would break its path.
    .regex(/^[^/\\]*$/, "A space's name cannot contain / or \\");
export const spaceDescription = z.string().max(50_000);
/** The roles the owner can give: there is one owner, set when the space is created. */
export const memberRole = z.enum(["editor", "reader"]);

export const spaces = {
    /** The caller's spaces, by name. */
    async list(db: SQL, viewer: SessionUser): Promise<Space[]> {
        return await db<Space[]>`
            select s.id, s.name, m.role from spaces s
            join space_members m on m.space_id = s.id and m.user_id = ${viewer.id}
            order by lower(s.name), s.id`;
    },

    /** A space of the caller's, with their role and its description; NOT_FOUND otherwise. */
    async get(db: SQL, viewer: SessionUser, id: Ulid): Promise<SpaceDetail> {
        const role = await requireRole(db, id, viewer);
        const [space] = await db<{ id: Ulid; name: string; description: string }[]>`
            select id, name, description from spaces where id = ${id}`;
        if (!space) {
            throw new RpcError("NOT_FOUND", `No space ${id}`);
        }
        const [resolve, data] = await Promise.all([
            linkResolver(db, viewer, id, space.description, canEdit(role)),
            loadRenderData(db, viewer, id, null, space.description),
        ]);
        return {
            id: space.id,
            name: space.name,
            role,
            html: renderMarkdown(space.description, resolve, data),
            description: role === "owner" ? space.description : null,
        };
    },

    /** Replaces the description (owner only). */
    async describe(db: SQL, viewer: SessionUser, id: Ulid, description: string): Promise<{ id: Ulid }> {
        await requireRole(db, id, viewer, ["owner"]);
        const [space] = await db<{ id: Ulid }[]>`
            update spaces set description = ${description} where id = ${id} returning id`;
        if (!space) {
            throw new RpcError("NOT_FOUND", `No space ${id}`);
        }
        return space;
    },

    /** A new space, owned by the caller. */
    async create(db: SQL, owner: SessionUser, name: string): Promise<Space> {
        return await db.begin(async (tx) => {
            const [space] = await tx<{ id: Ulid; name: string }[]>`
                insert into spaces (id, name) values (${ulid()}, ${name}) returning id, name`;
            if (!space) {
                throw new RpcError("INTERNAL", "The insert returned no row");
            }
            await tx`insert into space_members (space_id, user_id, role) values (${space.id}, ${owner.id}, 'owner')`;
            return { ...space, role: "owner" as const };
        });
    },

    async rename(db: SQL, viewer: SessionUser, id: Ulid, name: string): Promise<Space> {
        const role = await requireRole(db, id, viewer, ["owner"]);
        const [space] = await db<{ id: Ulid; name: string }[]>`
            update spaces set name = ${name} where id = ${id} returning id, name`;
        if (!space) {
            throw new RpcError("NOT_FOUND", `No space ${id}`);
        }
        return { ...space, role };
    },

    /** Its members, owner first. For the owner and editors (who share notes with them). */
    async members(db: SQL, viewer: SessionUser, id: Ulid): Promise<Member[]> {
        await requireRole(db, id, viewer, ["owner", "editor"]);
        return await db<Member[]>`
            select u.id as "userId", u.username, m.role from space_members m
            join users u on u.id = m.user_id
            where m.space_id = ${id}
            order by m.role = 'owner' desc, lower(u.username)`;
    },

    /** Adds someone by username (owner only). Someone already in the space is a CONFLICT. */
    async addMember(
        db: SQL,
        viewer: SessionUser,
        id: Ulid,
        username: string,
        role: "editor" | "reader",
    ): Promise<Member> {
        await requireRole(db, id, viewer, ["owner"]);
        const [user] = await db<{ id: number; username: string }[]>`
            select id, username from users where lower(username) = lower(${username})`;
        if (!user) {
            throw new RpcError("NOT_FOUND", `No user named ${username}`);
        }
        const [added] = await db<{ role: SpaceRole }[]>`
            insert into space_members (space_id, user_id, role) values (${id}, ${user.id}, ${role})
            on conflict do nothing returning role`;
        if (!added) {
            throw new RpcError("CONFLICT", `${user.username} is already in this space`);
        }
        return { userId: user.id, username: user.username, role: added.role };
    },

    /** Makes a member an editor or a reader (owner only; the owner stays the owner). */
    async setRole(
        db: SQL,
        viewer: SessionUser,
        id: Ulid,
        userId: number,
        role: "editor" | "reader",
    ): Promise<{ userId: number }> {
        await requireRole(db, id, viewer, ["owner"]);
        const [changed] = await db<{ userId: number }[]>`
            update space_members set role = ${role}
            where space_id = ${id} and user_id = ${userId} and role <> 'owner'
            returning user_id as "userId"`;
        if (!changed) {
            throw new RpcError("NOT_FOUND", `No member ${userId} to change`);
        }
        return changed;
    },

    /** What deleting the space would take, for the confirmation (owner only). */
    async deletion(db: SQL, viewer: SessionUser, id: Ulid): Promise<SpaceDeletion> {
        await requireRole(db, id, viewer, ["owner"]);
        const [counts] = await db<SpaceDeletion[]>`
            select
                (select count(*)::int from notes where space_id = ${id}) as notes,
                (select count(*)::int from note_versions where space_id = ${id}) as versions,
                (select count(*)::int from note_trash where space_id = ${id}) as trashed,
                (select count(*)::int from files where space_id = ${id}) as files,
                (select count(*)::int from space_members where space_id = ${id} and role <> 'owner') as members`;
        return counts!;
    },

    /**
     * Deletes the space and everything in it, for good (owner only): notes, their history,
     * its trash, its members, and its uploads, rows and stored files alike. Never a
     * procedure, so never an MCP tool: only `DELETE /spaces/<id>` (server.ts) calls it, from
     * the browser with its session cookie. `typedName` must be the space's name, as typed in
     * the confirmation. If the store fails, the transaction rolls back and nothing is deleted
     * (files already removed stay removed, as in `files.sweep`).
     */
    async remove(
        db: SQL,
        storage: Storage | null,
        viewer: SessionUser,
        id: Ulid,
        typedName: string,
    ): Promise<{ id: Ulid; name: string }> {
        await requireRole(db, id, viewer, ["owner"]);
        return await db.begin(async (tx) => {
            const [space] = await tx<{ name: string }[]>`select name from spaces where id = ${id} for update`;
            if (!space) {
                throw new RpcError("NOT_FOUND", `No space ${id}`);
            }
            if (typedName.trim() !== space.name) {
                throw new RpcError("INVALID_INPUT", `Type the space's name, "${space.name}", exactly to delete it`);
            }
            const stored = await tx<{ key: string }[]>`select key from files where space_id = ${id}`;
            if (stored.length > 0 && !storage) {
                throw new RpcError("INTERNAL", "This server cannot reach the stored files, so it cannot delete them");
            }
            // Everything else goes with it: every table refers to the space with `on delete cascade`.
            await tx`delete from spaces where id = ${id}`;
            for (const { key } of stored) {
                await storage!.remove(key);
            }
            return { id, name: space.name };
        });
    },

    /** Removes a member (owner only), and the notes shared with them in this space. */
    async removeMember(db: SQL, viewer: SessionUser, id: Ulid, userId: number): Promise<{ userId: number }> {
        await requireRole(db, id, viewer, ["owner"]);
        return await db.begin(async (tx) => {
            const [removed] = await tx<{ userId: number }[]>`
                delete from space_members
                where space_id = ${id} and user_id = ${userId} and role <> 'owner'
                returning user_id as "userId"`;
            if (!removed) {
                throw new RpcError("NOT_FOUND", `No member ${userId} to remove`);
            }
            await tx`
                delete from note_shares s using notes n
                where s.note_id = n.id and n.space_id = ${id} and s.user_id = ${userId}`;
            return removed;
        });
    },
};
