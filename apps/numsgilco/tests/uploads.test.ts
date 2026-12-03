// Images uploaded into notes: who may upload, what is accepted, and the note's portrait.
// Files go to a folder under .data/ (not the bucket): it serves them at /files/<key>.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { files, UNUSED_FOR_MS } from "../server/files.ts";
import { folderStorage, type Storage } from "../server/storage.ts";
import { call, signUp, type TestUser } from "./auth-helpers.ts";

const folder = join(import.meta.dir, "..", ".data", "test-files", `uploads-${crypto.randomUUID()}`);
let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let reader: TestUser;
let outsider: TestUser;
let spaceId: string;
let otherSpaceId: string;

/** The smallest valid PNG: one transparent pixel. */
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

function upload(user: TestUser | null, space: string, body: BodyInit, headers: Record<string, string> = {}) {
    return fetch(new URL(`/uploads/${space}`, server.url), {
        method: "POST",
        headers: { ...(user ? { Cookie: user.cookie } : {}), "X-File-Name": "king%20numsgil.png", ...headers },
        body,
    });
}

/** The error code an upload fails with, or "ok". */
async function outcome(response: Response): Promise<string> {
    return response.ok ? "ok" : ((await response.json()) as { error: { code: string } }).error.code;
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

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, storage: folderStorage(folder) });
    [owner, reader, outsider] = [await signUp(server.url), await signUp(server.url), await signUp(server.url)];
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Aerth" })).id;
    otherSpaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Elsewhere" })).id;
    await as(owner, "spaces.members.add", { spaceId, username: reader.username, role: "reader" });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
    await rm(folder, { recursive: true, force: true });
});

test("only the owner and editors upload; visitors, readers and outsiders are refused", async () => {
    expect(await outcome(await upload(null, spaceId, PNG))).toBe("UNAUTHORIZED");
    expect(await outcome(await upload(reader, spaceId, PNG))).toBe("FORBIDDEN");
    expect(await outcome(await upload(outsider, spaceId, PNG))).toBe("NOT_FOUND");
    expect(await outcome(await upload(owner, "not-a-space", PNG))).toBe("INVALID_INPUT");
    // Another site's page cannot upload with the user's cookie.
    expect(await outcome(await upload(owner, spaceId, PNG, { Origin: "https://evil.example" }))).toBe("FORBIDDEN");
});

test("only images, recognized by their bytes, and not too big", async () => {
    // An HTML page claiming to be a PNG is still HTML.
    const html = new TextEncoder().encode("<script>alert(1)</script>");
    expect(await outcome(await upload(owner, spaceId, html, { "Content-Type": "image/png" }))).toBe("INVALID_INPUT");
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(await outcome(await upload(owner, spaceId, svg))).toBe("INVALID_INPUT");
    expect(await outcome(await upload(owner, spaceId, new Uint8Array(0)))).toBe("INVALID_INPUT");
    const huge = new Uint8Array(11 * 1024 * 1024);
    huge.set(PNG);
    expect(await outcome(await upload(owner, spaceId, huge))).toBe("INVALID_INPUT");
});

test("an image is stored, served at its URL, and becomes a note's portrait", async () => {
    const response = await upload(owner, spaceId, PNG);
    expect(response.status).toBe(200);
    const image = (await response.json()) as { id: string; url: string; name: string };
    expect(image.name).toBe("king numsgil.png");
    expect(image.url).toMatch(new RegExp(`^/files/spaces/${spaceId}/[0-9A-Z]{26}\\.png$`));
    const served = await fetch(new URL(image.url, server.url));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toStartWith("image/png");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);

    const note = await as<{ id: string }>(owner, "notes.create", {
        spaceId,
        fields: fields("King Numsgil", { portraitId: image.id, body: `![The king](${image.url})` }),
    });
    // Readers see it too: uploads are public.
    const seen = await as<{ portrait: { url: string } | null; html: string }>(reader, "notes.get", { noteId: note.id });
    expect(seen.portrait?.url).toBe(image.url);
    expect(seen.html).toContain(`<img src="${image.url}" alt="The king"`);

    // Saving without it removes it.
    await as(owner, "notes.update", { noteId: note.id, fields: fields("King Numsgil") });
    expect((await as<{ portrait: unknown }>(owner, "notes.get", { noteId: note.id })).portrait).toBeNull();

    // An image of another space, or no image at all, is refused.
    const elsewhere = (await (await upload(owner, otherSpaceId, PNG)).json()) as { id: string };
    for (const portraitId of [elsewhere.id, "01ARZ3NDEKTSV4RRFFQ69G5FAV"]) {
        const refused = await call(server.url, owner, "notes.update", {
            noteId: note.id,
            fields: fields("King Numsgil", { portraitId }),
        });
        expect(refused.status).toBe(400);
    }
});

test("the sweep deletes uploads nothing uses once they are a day old, and keeps the rest", async () => {
    const storage = folderStorage(folder);
    const uploadOne = async () => {
        const image = (await (await upload(owner, spaceId, PNG)).json()) as { id: string; url: string };
        return { ...image, key: image.url.replace(/^\/files\//, "") };
    };
    const [portrait, inBody, inProperties, inDescription, unused] = [
        await uploadOne(),
        await uploadOne(),
        await uploadOne(),
        await uploadOne(),
        await uploadOne(),
    ];
    await as(owner, "notes.create", {
        spaceId,
        fields: fields("Uses them", {
            portraitId: portrait.id,
            body: `A map: ![Map](${inBody.url})`,
            properties: [{ key: "banner", value: inProperties.url }],
        }),
    });
    // Used from another space's front page still counts.
    await as(owner, "spaces.describe", { spaceId: otherSpaceId, description: `![Crest](${inDescription.url})` });
    const kept = [portrait, inBody, inProperties, inDescription];
    const rowCount = async () => (await database.db<{ n: number }[]>`select count(*)::int as n from files`)[0]?.n;

    // Too young: nothing goes, unused or not.
    const young = await files.sweep(database.db, storage);
    expect(young).not.toContain(unused.key);

    // The store failing keeps every row, for the next sweep.
    const later = Date.now() + UNUSED_FOR_MS + 60_000;
    const before = await rowCount();
    const failing: Storage = {
        ...storage,
        remove: () => Promise.reject(new Error("The bucket is down")),
    };
    await expect(files.sweep(database.db, failing, later)).rejects.toThrow("The bucket is down");
    expect(await rowCount()).toBe(before);

    const removed = await files.sweep(database.db, storage, later);
    expect(removed).toContain(unused.key);
    expect(await storage.stat(unused.key)).toBeNull();
    for (const file of kept) {
        expect(removed).not.toContain(file.key);
        expect(await storage.stat(file.key)).not.toBeNull();
    }
    const left = await database.db<{ key: string }[]>`select key from files`;
    expect(left.map((row) => row.key)).not.toContain(unused.key);
});

test("keys cannot reach outside the folder through /files/", async () => {
    expect((await fetch(new URL("/files/..%2F..%2Fpackage.json", server.url))).status).toBe(404);
    expect((await fetch(new URL("/files/nothing/here.png", server.url))).status).toBe(404);
});
