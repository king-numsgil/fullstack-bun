// Deleting a whole space: only its owner, only from the app (never an MCP client), only with
// its name typed; and then nothing of it is left, stored files included.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, grantAccessToken, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { folderStorage } from "../server/storage.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

const folder = join(import.meta.dir, "..", ".data", "test-files", `delete-space-${crypto.randomUUID()}`);
let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let editor: TestUser;
let outsider: TestUser;
let spaceId: string;
let otherSpaceId: string;
let fileUrl: string;

const PNG = Uint8Array.fromBase64(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
);

async function as<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (!response.ok) {
        throw new Error(`${key}: ${response.status} ${await response.text()}`);
    }
    return response.json() as Promise<T>;
}

const fields = (title: string, body = "") => ({
    title,
    body,
    parentId: null,
    tags: [],
    properties: [],
    visibility: "members",
    sharedWith: [],
});

/** DELETE /delete-space/<id>, as `user` (or with other headers), with the name typed. */
function deleteSpace(user: TestUser | null, id: string, name: unknown, headers: Record<string, string> = {}) {
    return fetch(new URL(`/delete-space/${id}`, server.url), {
        method: "DELETE",
        headers: { ...(user ? { Cookie: user.cookie } : {}), "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ name }),
    });
}

async function outcome(response: Response): Promise<string> {
    return response.ok ? "ok" : ((await response.json()) as { error: { code: string } }).error.code;
}

/** How many rows of the space are left, table by table. */
async function rowsOf(id: string) {
    const [counts] = await database.db<Record<string, number>[]>`
        select
            (select count(*)::int from spaces where id = ${id}) as spaces,
            (select count(*)::int from space_members where space_id = ${id}) as members,
            (select count(*)::int from notes where space_id = ${id}) as notes,
            (select count(*)::int from note_versions where space_id = ${id}) as versions,
            (select count(*)::int from note_trash where space_id = ${id}) as trash,
            (select count(*)::int from files where space_id = ${id}) as files`;
    return counts!;
}

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, storage: folderStorage(folder), discord: fakeDiscord.login });
    [owner, editor, outsider] = [await signUp(server.url), await signUp(server.url), await signUp(server.url)];
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Test bed" })).id;
    otherSpaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Keep me" })).id;
    await as(owner, "spaces.members.add", { spaceId, username: editor.username, role: "editor" });

    // Notes, a second version, a trashed note, an uploaded file, a note in the other space.
    const uploaded = await fetch(new URL(`/uploads/${spaceId}`, server.url), {
        method: "POST",
        headers: { Cookie: owner.cookie, "X-File-Name": "pixel.png" },
        body: PNG,
    });
    fileUrl = ((await uploaded.json()) as { url: string }).url;
    const kept = await as<{ id: string; version: number }>(owner, "notes.create", {
        spaceId,
        fields: fields("Kept", `![pixel](${fileUrl})`),
    });
    await as(owner, "notes.update", { noteId: kept.id, fields: fields("Kept", "Changed."), baseVersion: kept.version });
    const scrap = await as<{ id: string }>(owner, "notes.create", { spaceId, fields: fields("Scrap") });
    await as(owner, "notes.remove", { noteId: scrap.id });
    await as(owner, "notes.create", { spaceId: otherSpaceId, fields: fields("Elsewhere") });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
    await rm(folder, { recursive: true, force: true });
});

test("the confirmation counts what would go, for the owner only", async () => {
    expect(await as(owner, "spaces.deletion", { spaceId })).toEqual({
        notes: 1,
        versions: 3,
        trashed: 1,
        files: 1,
        members: 1,
    });
    expect((await call(server.url, editor, "spaces.deletion", { spaceId })).status).toBe(403);
    expect((await call(server.url, outsider, "spaces.deletion", { spaceId })).status).toBe(404);
});

test("only the owner, from the site, with the name typed exactly; never an MCP client's token", async () => {
    const before = await rowsOf(spaceId);
    expect(await outcome(await deleteSpace(null, spaceId, "Test bed"))).toBe("UNAUTHORIZED");
    expect(await outcome(await deleteSpace(editor, spaceId, "Test bed"))).toBe("FORBIDDEN");
    expect(await outcome(await deleteSpace(outsider, spaceId, "Test bed"))).toBe("NOT_FOUND");
    expect(await outcome(await deleteSpace(owner, spaceId, "test bed"))).toBe("INVALID_INPUT");
    expect(await outcome(await deleteSpace(owner, spaceId, ""))).toBe("INVALID_INPUT");
    expect(await outcome(await deleteSpace(owner, spaceId, 42))).toBe("INVALID_INPUT");
    expect(await outcome(await deleteSpace(owner, "not-a-space", "Test bed"))).toBe("NOT_FOUND");
    // Another site's page cannot do it with the owner's cookie.
    expect(await outcome(await deleteSpace(owner, spaceId, "Test bed", { Origin: "https://evil.example" }))).toBe(
        "FORBIDDEN",
    );
    // An MCP client's token is not a session cookie: the route does not know it.
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${owner.username}`;
    const token = await grantAccessToken(database.db, row!.id, new URL("/mcp", server.url).href);
    expect(await outcome(await deleteSpace(null, spaceId, "Test bed", { Authorization: `Bearer ${token}` }))).toBe(
        "UNAUTHORIZED",
    );
    // Nothing of it changed.
    expect(await rowsOf(spaceId)).toEqual(before);
    expect((await fetch(new URL(fileUrl, server.url))).status).toBe(200);
});

test("deleting takes everything in the space, its stored files too, and nothing else", async () => {
    const response = await deleteSpace(owner, spaceId, "Test bed");
    expect(await response.json()).toEqual({ id: spaceId, name: "Test bed" });
    expect(await rowsOf(spaceId)).toEqual({ spaces: 0, members: 0, notes: 0, versions: 0, trash: 0, files: 0 });
    expect((await fetch(new URL(fileUrl, server.url))).status).toBe(404);
    // Gone for its members too; the other space is untouched.
    expect((await call(server.url, editor, "spaces.get", { spaceId })).status).toBe(404);
    expect((await as<{ id: string }[]>(owner, "spaces.list")).map((space) => space.id)).toEqual([otherSpaceId]);
    expect((await rowsOf(otherSpaceId)).notes).toBe(1);
    // Once is enough.
    expect(await outcome(await deleteSpace(owner, spaceId, "Test bed"))).toBe("NOT_FOUND");
});
