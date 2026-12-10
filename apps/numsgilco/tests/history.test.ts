// Note history, save conflicts and the trash (server/history.ts, server/trash.ts).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { files, UNUSED_FOR_MS } from "../server/files.ts";
import { STALE_VERSION } from "../server/notes.ts";
import { folderStorage } from "../server/storage.ts";
import { trash, TRASH_DAYS } from "../server/trash.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

const folder = join(import.meta.dir, "..", ".data", "test-files", `history-${crypto.randomUUID()}`);
let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let editor: TestUser;
let reader: TestUser;
let outsider: TestUser;
let spaceId: string;
let readerId = 0;

async function as<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (!response.ok) throw new Error(`${key}: ${response.status} ${await response.text()}`);
    return response.json() as Promise<T>;
}

/** The error a call fails with, as "CODE: message", or "ok". */
async function outcome(user: TestUser, key: string, input?: unknown): Promise<string> {
    const response = await call(server.url, user, key, input);
    if (response.ok) return "ok";
    const { error } = (await response.json()) as { error: { code: string; message: string } };
    return `${error.code}: ${error.message}`;
}

const fields = (title: string, more: Record<string, unknown> = {}) => ({
    title,
    body: "",
    parentId: null,
    tags: [],
    properties: [],
    visibility: "members",
    sharedWith: [],
    ...more,
});

interface History {
    current: number;
    versions: { version: number; title: string; reason: string; savedBy: string | null }[];
}
interface Note {
    id: string;
    title: string;
    body: string | null;
    version: number;
    html: string;
}

const create = (title: string, more: Record<string, unknown> = {}) =>
    as<{ id: string }>(owner, "notes.create", { spaceId, fields: fields(title, more) }).then((n) => n.id);
const update = (
    user: TestUser,
    noteId: string,
    title: string,
    more: Record<string, unknown> = {},
    baseVersion?: number,
) => call(server.url, user, "notes.update", { noteId, fields: fields(title, more), baseVersion });

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, storage: folderStorage(folder), discord: fakeDiscord.login });
    [owner, editor, reader, outsider] = [
        await signUp(server.url),
        await signUp(server.url),
        await signUp(server.url),
        await signUp(server.url),
    ];
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Aerth" })).id;
    await as(owner, "spaces.members.add", { spaceId, username: editor.username, role: "editor" });
    readerId = (
        await as<{ userId: number }>(owner, "spaces.members.add", {
            spaceId,
            username: reader.username,
            role: "reader",
        })
    ).userId;
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
    await rm(folder, { recursive: true, force: true });
});

test("every save is a version, with who and why; the note knows its latest", async () => {
    const id = await create("Chronicle", { body: "One." });
    await update(owner, id, "Chronicle", { body: "Two." });
    await update(editor, id, "Chronicle", { body: "Three." });
    const list = await as<History>(owner, "notes.history.list", { noteId: id });
    expect(list.current).toBe(3);
    expect(list.versions.map((v) => [v.version, v.reason, v.savedBy])).toEqual([
        [3, "save", editor.username],
        [2, "save", owner.username],
        [1, "create", owner.username],
    ]);
    expect((await as<Note>(owner, "notes.get", { noteId: id })).version).toBe(3);
    const first = await as<{ body: string; html: string }>(owner, "notes.history.get", { noteId: id, version: 1 });
    expect(first.body).toBe("One.");
    expect(first.html).toBe("<p>One.</p>\n");
});

test("a save from an older version is refused; from the latest it goes through", async () => {
    const id = await create("Contested", { body: "Start." });
    // Both open version 1; the editor saves first.
    expect((await update(editor, id, "Contested", { body: "Editor's." }, 1)).status).toBe(200);
    const stale = await update(owner, id, "Contested", { body: "Owner's." }, 1);
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { message: string } }).error.message).toBe(STALE_VERSION);
    expect((await as<Note>(owner, "notes.get", { noteId: id })).body).toBe("Editor's.");
    // Saving over it on purpose: from the version now there.
    expect((await update(owner, id, "Contested", { body: "Owner's." }, 2)).status).toBe(200);
    // Without a base version, no check (scripts, the API).
    expect((await update(owner, id, "Contested", { body: "Whatever." })).status).toBe(200);
});

test("a rename rewriting a note's links is a version of it, so an editor working from before conflicts", async () => {
    const linking = await create("Linking", { body: "See [[Target]]." });
    const target = await create("Target");
    await update(owner, target, "Target renamed");
    const list = await as<History>(owner, "notes.history.list", { noteId: linking });
    expect(list.versions[0]).toMatchObject({ version: 2, reason: "rename", savedBy: owner.username });
    expect((await update(editor, linking, "Linking", { body: "See [[Target]], edited." }, 1)).status).toBe(409);
});

test("restoring a version makes a new one; compacting keeps only the current", async () => {
    const id = await create("Draft", { body: "First draft.", tags: ["a"] });
    await update(owner, id, "Draft v2", { body: "Second draft." });
    const restored = await as<{ version: number }>(owner, "notes.history.restore", { noteId: id, version: 1 });
    expect(restored.version).toBe(3);
    const note = await as<Note & { tags: string[] }>(owner, "notes.get", { noteId: id });
    expect([note.title, note.body, note.tags]).toEqual(["Draft", "First draft.", ["a"]]);
    expect((await as<History>(owner, "notes.history.list", { noteId: id })).versions[0]?.reason).toBe("restore");

    expect(await as<{ removed: number }>(editor, "notes.history.compact", { noteId: id })).toMatchObject({
        removed: 2,
    });
    const left = await as<History>(owner, "notes.history.list", { noteId: id });
    expect(left.versions.map((v) => v.version)).toEqual([3]);
});

test("readers never see history or the trash; outsiders not even that it exists", async () => {
    const id = await create("Lore", { body: "Public." });
    expect(await outcome(reader, "notes.history.list", { noteId: id })).toStartWith("FORBIDDEN");
    expect(await outcome(reader, "notes.history.get", { noteId: id, version: 1 })).toStartWith("FORBIDDEN");
    expect(await outcome(reader, "notes.history.restore", { noteId: id, version: 1 })).toStartWith("FORBIDDEN");
    expect(await outcome(reader, "notes.history.compact", { noteId: id })).toStartWith("FORBIDDEN");
    expect(await outcome(outsider, "notes.history.list", { noteId: id })).toStartWith("NOT_FOUND");
    expect(await outcome(reader, "trash.list", { spaceId })).toStartWith("FORBIDDEN");
    expect(await outcome(outsider, "trash.list", { spaceId })).toStartWith("NOT_FOUND");
});

test("deleting moves a note to the trash; restoring brings it back whole, under its own id", async () => {
    const parent = await create("Parent");
    const id = await create("Secret", {
        body: "Mentions [[Parent]].",
        parentId: parent,
        visibility: "shared",
        sharedWith: [readerId],
    });
    const child = await create("Child of secret", { parentId: id });
    const moved = await create("Moved child", { parentId: id });
    await as(editor, "notes.remove", { noteId: id });

    expect(await outcome(owner, "notes.get", { noteId: id })).toStartWith("NOT_FOUND");
    const binned = await as<{ id: string; title: string; deletedBy: string; purgeAt: string }[]>(owner, "trash.list", {
        spaceId,
    });
    expect(binned.map((n) => [n.id, n.title, n.deletedBy])).toEqual([[id, "Secret", editor.username]]);
    expect(Date.parse(binned[0]!.purgeAt) - Date.now()).toBeGreaterThan((TRASH_DAYS - 1) * 86_400_000);
    // Its children moved to the top; one of them is then put elsewhere.
    expect((await as<{ parentId: string | null }>(owner, "notes.get", { noteId: child })).parentId).toBeNull();
    expect((await update(owner, moved, "Moved child", { parentId: parent })).status).toBe(200);

    await as(owner, "trash.restore", { noteId: id });
    // The child still at the top comes back under it; the one moved since stays where it was put.
    const parentOf = async (noteId: string) =>
        (await as<{ parentId: string | null }>(owner, "notes.get", { noteId })).parentId;
    expect(await parentOf(child)).toBe(id);
    expect(await parentOf(moved)).toBe(parent);
    const back = await as<Note & { parentId: string | null }>(reader, "notes.get", { noteId: id });
    expect([back.title, back.parentId]).toEqual(["Secret", parent]);
    expect(back.html).toContain(`/spaces/${spaceId}/notes/${parent}`);
    expect(
        (await as<{ backlinks: { id: string }[] }>(owner, "notes.get", { noteId: parent })).backlinks.map((n) => n.id),
    ).toContain(id);
    expect((await as<History>(owner, "notes.history.list", { noteId: id })).versions[0]?.reason).toBe("untrash");
    expect(await as<unknown[]>(owner, "trash.list", { spaceId })).toEqual([]);
    // Its owner (who created it) comes back too, not whoever deleted or restored it.
    const [row] = await database.db<{ owner: string | null }[]>`
        select u.username as owner from notes n left join users u on u.id = n.created_by where n.id = ${id}`;
    expect(row?.owner).toBe(owner.username);
});

test("restoring leaves a former child at the top when it has become the note's ancestor", async () => {
    const grand = await create("Grand");
    const middle = await create("Middle", { parentId: grand });
    const below = await create("Below", { parentId: middle });
    await as(owner, "notes.remove", { noteId: middle });
    // Below is at the top; Grand moves under it, so Middle would come back under Below's line.
    expect((await update(owner, grand, "Grand", { parentId: below })).status).toBe(200);
    await as(owner, "trash.restore", { noteId: middle });
    const parentOf = async (noteId: string) =>
        (await as<{ parentId: string | null }>(owner, "notes.get", { noteId })).parentId;
    expect([await parentOf(middle), await parentOf(grand), await parentOf(below)]).toEqual([grand, below, null]);
});

test("a trashed note whose title was taken again cannot come back until renamed; forgetting deletes it for good", async () => {
    const id = await create("Twin");
    await as(owner, "notes.remove", { noteId: id });
    await create("Twin");
    expect(await outcome(owner, "trash.restore", { noteId: id })).toBe(
        'CONFLICT: A note called "Twin" exists again in this space: rename it, then restore this one',
    );
    await as(owner, "trash.forget", { noteId: id });
    expect(await as<unknown[]>(owner, "trash.list", { spaceId })).toEqual([]);
    const versions = await database.db<
        { n: number }[]
    >`select count(*)::int as n from note_versions where note_id = ${id}`;
    expect(versions[0]?.n).toBe(0);
});

test("the daily sweep empties the trash after 30 days", async () => {
    const id = await create("Old news");
    await as(owner, "notes.remove", { noteId: id });
    expect(await trash.purge(database.db)).toBe(0);
    expect(await trash.purge(database.db, Date.now() + (TRASH_DAYS + 1) * 86_400_000)).toBe(1);
    expect(await as<unknown[]>(owner, "trash.list", { spaceId })).toEqual([]);
});

test("an image only an old version uses is kept, until the history is compacted", async () => {
    const PNG = Uint8Array.fromBase64(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    );
    const upload = await fetch(new URL(`/uploads/${spaceId}`, server.url), {
        method: "POST",
        headers: { Cookie: owner.cookie, "X-File-Name": "map.png" },
        body: PNG,
    });
    const image = (await upload.json()) as { url: string };
    const key = image.url.replace(/^\/files\//, "");
    const id = await create("Map", { body: `![map](${image.url})` });
    await update(owner, id, "Map", { body: "The map is gone from the text." });

    const storage = folderStorage(folder);
    const later = Date.now() + UNUSED_FOR_MS + 60_000;
    expect(await files.sweep(database.db, storage, later)).not.toContain(key);
    await as(owner, "notes.history.compact", { noteId: id });
    expect(await files.sweep(database.db, storage, later)).toContain(key);
});
