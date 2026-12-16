// Who sees and changes what in a space: owner, editor, reader and outsider, over HTTP.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { createSecrets } from "@/server/chat/secrets.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";
import { startFakeProvider } from "./fake-provider.ts";

let database: TestDatabase;
const provider = startFakeProvider();
let server: ReturnType<typeof startServer>;
/** Owner of the space. */
let owner: TestUser;
let editor: TestUser;
let reader: TestUser;
/** A second reader, with nothing shared. */
let other: TestUser;
let outsider: TestUser;
let spaceId: string;
const ids: Record<string, string> = {};
const userIds = { editor: 0, reader: 0, other: 0 };

async function as<T>(user: TestUser | null, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (!response.ok) {
        throw new Error(`${key}: ${response.status} ${await response.text()}`);
    }
    return response.json() as Promise<T>;
}

/** The error code a call fails with, or "ok". */
async function outcome(user: TestUser | null, key: string, input?: unknown): Promise<string> {
    const response = await call(server.url, user, key, input);
    return response.ok ? "ok" : ((await response.json()) as { error: { code: string } }).error.code;
}

const fields = (title: string, more: Record<string, unknown> = {}) => ({
    title,
    body: "",
    parentId: null,
    tags: [],
    properties: [],
    visibility: "private",
    sharedWith: [],
    ...more,
});

interface Note {
    id: string;
    title: string;
    html: string;
    body: string | null;
    canEdit: boolean;
    backlinks: { id: string; title: string }[];
    children: { id: string; title: string }[];
    ancestors: { id: string; title: string }[];
    sharedWith: { userId: number }[] | null;
}

async function create(title: string, more: Record<string, unknown> = {}): Promise<string> {
    const note = await as<{ id: string }>(owner, "notes.create", { spaceId, fields: fields(title, more) });
    ids[title] = note.id;
    return note.id;
}

const visibleTitles = async (user: TestUser) =>
    (await as<{ title: string }[]>(user, "notes.tree", { spaceId })).map((note) => note.title).sort();

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({
        port: 0,
        db: database.db,
        discord: fakeDiscord.login,
        chat: { secrets: createSecrets("a test secret, long enough"), checkHost: async () => {} },
    });
    [owner, editor, reader, other, outsider] = await Promise.all([
        signUp(server.url),
        signUp(server.url),
        signUp(server.url),
        signUp(server.url),
        signUp(server.url),
    ]);
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Aldor" })).id;
    for (const [name, user, role] of [
        ["editor", editor, "editor"],
        ["reader", reader, "reader"],
        ["other", other, "reader"],
    ] as const) {
        userIds[name] = (
            await as<{ userId: number }>(owner, "spaces.members.add", { spaceId, username: user.username, role })
        ).userId;
    }

    await create("Secret plot", { body: "The king is [[Public lore|a fraud]]." });
    await create("Public lore", { visibility: "members", body: "See [[Secret plot]] and [[Handout]]." });
    await create("Handout", {
        visibility: "shared",
        sharedWith: [userIds.reader],
        parentId: ids["Secret plot"],
        body: "For the players. $\\sqrt{2}$",
    });
});

afterAll(async () => {
    await server.stop(true);
    await provider.stop();
    await database.drop();
});

test("a chat project's note is its prompt only while its user may read it", async () => {
    const added = await as<{ id: string }>(reader, "chat.providers.add", {
        preset: null,
        baseUrl: provider.url,
        key: provider.key,
    });
    const model = await as<{ id: string }>(reader, "chat.models.add", { providerId: added.id, model: "fake/model-a" });
    const project = await as<{ id: string }>(reader, "chat.projects.add", { name: "Spy" });
    const systemPrompt = async (noteId: string) => {
        await as(reader, "chat.projects.update", { id: project.id, systemPrompt: "Fallback.", noteId });
        const { chatId, replyId } = await as<{ chatId: string; replyId: string }>(reader, "chat.chats.start", {
            projectId: project.id,
            modelId: model.id,
            content: "Hi",
        });
        for (let tries = 0; ; tries++) {
            const outline = await as<{ messages: { id: string; status: string }[]; promptNote: string }>(
                reader,
                "chat.chats.outline",
                { id: chatId },
            );
            if (outline.messages.some((message) => message.id === replyId && message.status === "done")) {
                const sent = provider.requests.at(-1)?.messages as { content: string }[];
                return { prompt: sent[0]?.content, promptNote: outline.promptNote };
            }
            if (tries > 200) throw new Error("The reply never finished");
            await Bun.sleep(20);
        }
    };
    // Shared with the reader: the note's text.
    expect(await systemPrompt(ids.Handout ?? "")).toMatchObject({ promptNote: "used" });
    expect((await systemPrompt(ids.Handout ?? "")).prompt).toContain("For the players.");
    // Hidden from them: the project's own text, and nothing of the note.
    expect(await systemPrompt(ids["Secret plot"] ?? "")).toEqual({ prompt: "Fallback.", promptNote: "missing" });
});

test("a project's note picker offers only notes its user may read", async () => {
    const titles = async (user: TestUser, text: string) =>
        (await as<{ title: string }[]>(user, "chat.projects.notes", { text })).map((note) => note.title).sort();
    // Before typing: the readable ones, by last change.
    expect(await titles(owner, "")).toEqual(["Handout", "Public lore", "Secret plot"]);
    expect(await titles(reader, "")).toEqual(["Handout", "Public lore"]);
    expect(await titles(other, "")).toEqual(["Public lore"]);
    expect(await titles(outsider, "")).toEqual([]);
    // Typed: by title, still only the readable ones.
    expect(await titles(reader, "secret")).toEqual([]);
    expect(await titles(owner, "secret")).toEqual(["Secret plot"]);
    expect(await titles(other, "hand")).toEqual([]);
    expect(await outcome(null, "chat.projects.notes", { text: "" })).toBe("UNAUTHORIZED");
});

test("visitors and outsiders cannot open the space or its notes", async () => {
    expect(await outcome(null, "spaces.list")).toBe("UNAUTHORIZED");
    expect(await outcome(outsider, "spaces.get", { spaceId })).toBe("NOT_FOUND");
    expect(await outcome(outsider, "notes.tree", { spaceId })).toBe("NOT_FOUND");
    expect(await outcome(outsider, "notes.get", { noteId: ids["Public lore"] })).toBe("NOT_FOUND");
    expect(await outcome(outsider, "notes.search", { spaceId, text: "king" })).toBe("NOT_FOUND");
    expect(await as<unknown[]>(outsider, "spaces.list")).toEqual([]);
});

test("owner and editors see every note; a reader sees members' notes and those shared with them", async () => {
    const all = ["Handout", "Public lore", "Secret plot"];
    expect(await visibleTitles(owner)).toEqual(all);
    expect(await visibleTitles(editor)).toEqual(all);
    expect(await visibleTitles(reader)).toEqual(["Handout", "Public lore"]);
    expect(await visibleTitles(other)).toEqual(["Public lore"]);
    // Hidden is the same as absent.
    expect(await outcome(reader, "notes.get", { noteId: ids["Secret plot"] })).toBe("NOT_FOUND");
    expect(await outcome(other, "notes.get", { noteId: ids.Handout })).toBe("NOT_FOUND");
});

test("ids are ULIDs: a note's creation date comes from its id, and other ids are refused", async () => {
    const before = Date.now();
    const id = await create("Fresh");
    const note = await as<{ id: string; createdAt: string }>(owner, "notes.get", { noteId: id });
    expect(id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(new Date(note.createdAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(note.createdAt).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await outcome(owner, "notes.get", { noteId: "1" })).toBe("INVALID_INPUT");
    expect(await outcome(owner, "spaces.get", { spaceId: id.toLowerCase() })).toBe("INVALID_INPUT");
    // A well-formed id of nothing.
    expect(await outcome(owner, "notes.get", { noteId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" })).toBe("NOT_FOUND");
    expect(await outcome(owner, "notes.remove", { noteId: id })).toBe("ok");
});

test("readers get the rendering, never the Markdown or the share list", async () => {
    const seen = await as<Note>(reader, "notes.get", { noteId: ids.Handout });
    expect(seen.canEdit).toBe(false);
    expect(seen.body).toBeNull();
    expect(seen.sharedWith).toBeNull();
    expect(seen.html).toContain("<math>");
    // Its parent is hidden from this reader, so it has no visible ancestors.
    expect(seen.ancestors).toEqual([]);

    const edited = await as<Note>(editor, "notes.get", { noteId: ids.Handout });
    expect(edited.canEdit).toBe(true);
    expect(edited.body).toContain("For the players.");
    expect(edited.sharedWith?.map((person) => person.userId)).toEqual([userIds.reader]);
    expect(edited.ancestors.map((note) => note.title)).toEqual(["Secret plot"]);
});

test("links and backlinks do not reveal notes the reader cannot see", async () => {
    const forReader = await as<Note>(reader, "notes.get", { noteId: ids["Public lore"] });
    expect(forReader.html).toContain('<span class="wikilink unknown">Secret plot</span>');
    expect(forReader.html).toContain(`<a href="/spaces/${spaceId}/notes/${ids.Handout}" class="wikilink">Handout</a>`);
    expect(forReader.backlinks).toEqual([]);

    const forOwner = await as<Note>(owner, "notes.get", { noteId: ids["Public lore"] });
    expect(forOwner.backlinks.map((note) => note.title)).toEqual(["Secret plot"]);
    expect(forOwner.html).toContain(`href="/spaces/${spaceId}/notes/${ids["Secret plot"]}"`);

    const secret = await as<Note>(owner, "notes.get", { noteId: ids["Secret plot"] });
    expect(secret.children.map((note) => note.title)).toEqual(["Handout"]);
    expect(secret.backlinks.map((note) => note.title)).toEqual(["Public lore"]);
});

test("search finds only what the caller may read", async () => {
    const titles = async (user: TestUser, text: string) =>
        (await as<{ title: string }[]>(user, "notes.search", { spaceId, text })).map((note) => note.title);
    expect(await titles(owner, "king")).toEqual(["Secret plot"]);
    expect(await titles(reader, "king")).toEqual([]);
    // LIKE wildcards are literal.
    expect(await titles(owner, "%")).toEqual([]);
});

test("the command palette finds only the spaces and notes the caller may open", async () => {
    interface Found {
        spaces: { name: string }[];
        notes: { title: string; spaceName: string }[];
        characters: unknown[];
    }
    const found = (user: TestUser | null, text: string) => as<Found>(user, "search", { text });
    const titles = async (user: TestUser | null, text: string) =>
        (await found(user, text)).notes.map((note) => note.title).sort();

    expect(await titles(owner, "o")).toEqual(["Handout", "Public lore", "Secret plot"]);
    expect(await titles(reader, "o")).toEqual(["Handout", "Public lore"]);
    expect(await titles(other, "o")).toEqual(["Public lore"]);
    expect(await titles(outsider, "o")).toEqual([]);
    expect((await found(reader, "lore")).notes).toEqual([
        expect.objectContaining({ title: "Public lore", spaceName: "Aldor" }),
    ]);
    // Spaces: members only. Visitors get none of it, and no error (spells and feats are public).
    expect((await found(reader, "ald")).spaces.map((space) => space.name)).toEqual(["Aldor"]);
    expect((await found(outsider, "ald")).spaces).toEqual([]);
    expect(await found(null, "ald")).toMatchObject({ spaces: [], notes: [], characters: [] });
    // LIKE wildcards are literal.
    expect(await titles(owner, "%")).toEqual([]);
});

test("readers cannot write, and only the owner manages members", async () => {
    expect(await outcome(reader, "notes.create", { spaceId, fields: fields("Mine") })).toBe("FORBIDDEN");
    expect(await outcome(reader, "notes.update", { noteId: ids["Public lore"], fields: fields("Public lore") })).toBe(
        "FORBIDDEN",
    );
    expect(await outcome(reader, "notes.remove", { noteId: ids["Public lore"] })).toBe("FORBIDDEN");
    // A note the reader cannot see is not there, even to change.
    expect(await outcome(reader, "notes.remove", { noteId: ids["Secret plot"] })).toBe("NOT_FOUND");
    expect(await outcome(reader, "notes.preview", { spaceId, body: "x" })).toBe("FORBIDDEN");
    expect(await outcome(reader, "spaces.members.list", { spaceId })).toBe("FORBIDDEN");
    expect(await outcome(editor, "spaces.members.add", { spaceId, username: outsider.username, role: "reader" })).toBe(
        "FORBIDDEN",
    );
    expect(await outcome(editor, "spaces.rename", { spaceId, name: "Mine now" })).toBe("FORBIDDEN");
    expect(await outcome(owner, "spaces.members.add", { spaceId, username: reader.username, role: "editor" })).toBe(
        "CONFLICT",
    );
    expect(await outcome(owner, "spaces.members.add", { spaceId, username: "nobody_at_all", role: "reader" })).toBe(
        "NOT_FOUND",
    );
});

test("an editor writes notes; titles are unique per space, whatever the case", async () => {
    const note = await as<{ id: string }>(editor, "notes.create", { spaceId, fields: fields("Timeline") });
    expect(await outcome(editor, "notes.create", { spaceId, fields: fields("TIMELINE") })).toBe("CONFLICT");
    expect(await outcome(editor, "notes.create", { spaceId, fields: fields("Bad [title]") })).toBe("INVALID_INPUT");
    expect(await outcome(editor, "notes.remove", { noteId: note.id })).toBe("ok");
});

test("a note cannot move under itself or one of its own notes", async () => {
    expect(
        await outcome(owner, "notes.update", {
            noteId: ids["Secret plot"],
            fields: fields("Secret plot", { parentId: ids.Handout }),
        }),
    ).toBe("INVALID_INPUT");
    expect(
        await outcome(owner, "notes.update", {
            noteId: ids["Secret plot"],
            fields: fields("Secret plot", { parentId: ids["Secret plot"] }),
        }),
    ).toBe("INVALID_INPUT");
});

test("shares only reach members, and leaving a space ends them", async () => {
    const shared = await create("Map", { visibility: "shared", sharedWith: [userIds.other, 999_999] });
    const note = await as<Note>(owner, "notes.get", { noteId: shared });
    expect(note.sharedWith?.map((person) => person.userId)).toEqual([userIds.other]);
    expect(await outcome(other, "notes.get", { noteId: shared })).toBe("ok");

    await as(owner, "spaces.members.remove", { spaceId, userId: userIds.other });
    expect(await outcome(other, "notes.get", { noteId: shared })).toBe("NOT_FOUND");
    await as(owner, "spaces.members.add", { spaceId, username: other.username, role: "reader" });
    expect(await outcome(other, "notes.get", { noteId: shared })).toBe("NOT_FOUND");
});

test("the front page: the owner describes the space; owner and editors pin notes", async () => {
    interface SpaceDetail {
        html: string;
        description: string | null;
    }
    expect(await outcome(editor, "spaces.describe", { spaceId, description: "Mine" })).toBe("FORBIDDEN");
    expect(await outcome(reader, "spaces.describe", { spaceId, description: "Mine" })).toBe("FORBIDDEN");
    expect(await outcome(outsider, "spaces.describe", { spaceId, description: "Mine" })).toBe("NOT_FOUND");
    await as(owner, "spaces.describe", {
        spaceId,
        description: "A world. Start at [[Secret plot]], then [[Handout]].",
    });

    // The owner gets the Markdown back; the others the rendering only, with links resolved
    // for them like a note's.
    const forOwner = await as<SpaceDetail>(owner, "spaces.get", { spaceId });
    expect(forOwner.description).toContain("[[Secret plot]]");
    const forEditor = await as<SpaceDetail>(editor, "spaces.get", { spaceId });
    expect(forEditor.description).toBeNull();
    expect(forEditor.html).toContain(`href="/spaces/${spaceId}/notes/${ids["Secret plot"]}"`);
    const forReader = await as<SpaceDetail>(reader, "spaces.get", { spaceId });
    expect(forReader.html).toContain('<span class="wikilink unknown">Secret plot</span>');
    expect(forReader.html).toContain(`href="/spaces/${spaceId}/notes/${ids.Handout}"`);

    const pinnedTitles = async (user: TestUser) =>
        (await as<{ title: string; pinnedAt: string | null }[]>(user, "notes.tree", { spaceId }))
            .filter((note) => note.pinnedAt !== null)
            .map((note) => note.title)
            .sort();
    const before = await as<{ updatedAt: string }>(owner, "notes.get", { noteId: ids["Public lore"] });
    expect(await outcome(editor, "notes.pin", { noteId: ids["Public lore"], pinned: true })).toBe("ok");
    expect(await outcome(owner, "notes.pin", { noteId: ids["Secret plot"], pinned: true })).toBe("ok");
    expect(await outcome(reader, "notes.pin", { noteId: ids["Public lore"], pinned: false })).toBe("FORBIDDEN");
    expect(await outcome(reader, "notes.pin", { noteId: ids["Secret plot"], pinned: false })).toBe("NOT_FOUND");
    // Pinning is not an edit of the note.
    const after = await as<{ updatedAt: string }>(owner, "notes.get", { noteId: ids["Public lore"] });
    expect(after.updatedAt).toBe(before.updatedAt);
    // A reader sees only the pins they can read.
    expect(await pinnedTitles(owner)).toEqual(["Public lore", "Secret plot"]);
    expect(await pinnedTitles(reader)).toEqual(["Public lore"]);

    expect(await outcome(owner, "notes.pin", { noteId: ids["Secret plot"], pinned: false })).toBe("ok");
    expect(await pinnedTitles(owner)).toEqual(["Public lore"]);
});

test("renaming a note rewrites the links to it, in notes and the description", async () => {
    const handout = (title: string) =>
        fields(title, {
            visibility: "shared",
            sharedWith: [userIds.reader],
            parentId: ids["Secret plot"],
            body: "For the players. $\\sqrt{2}$",
        });
    const before = await as<{ updatedAt: string }>(owner, "notes.get", { noteId: ids["Public lore"] });
    await as(editor, "notes.update", { noteId: ids.Handout, fields: handout("Player handout") });

    const lore = await as<Note>(owner, "notes.get", { noteId: ids["Public lore"] });
    expect(lore.body).toBe("See [[Secret plot]] and [[Player handout]].");
    expect(lore.html).toContain(`href="/spaces/${spaceId}/notes/${ids.Handout}"`);
    // Not an edit of the notes that link to it.
    expect((lore as Note & { updatedAt: string }).updatedAt).toBe(before.updatedAt);
    const renamed = await as<Note>(owner, "notes.get", { noteId: ids.Handout });
    expect(renamed.backlinks.map((note) => note.title)).toEqual(["Public lore"]);
    const space = await as<{ description: string }>(owner, "spaces.get", { spaceId });
    expect(space.description).toContain("then [[Player handout]].");

    // A change of case only is not a rename: links already match.
    await as(editor, "notes.update", { noteId: ids.Handout, fields: handout("player handout") });
    expect((await as<Note>(owner, "notes.get", { noteId: ids["Public lore"] })).body).toContain("[[Player handout]]");
    await as(editor, "notes.update", { noteId: ids.Handout, fields: handout("Handout") });
});

test("queries list only the notes the reader may see, in notes and in the space's description", async () => {
    const query = [
        "```query",
        'list file.owner where file.title = "Secret plot" or file.title = "Public lore" or file.title = "Handout"',
        "```",
    ].join("\n");
    await create("Index", { visibility: "members", body: query });
    const listed = async (user: TestUser) => {
        const html = (await as<Note>(user, "notes.get", { noteId: ids.Index })).html;
        return ["Secret plot", "Public lore", "Handout"].filter((title) => html.includes(`>${title}</a>`));
    };
    expect(await listed(owner)).toEqual(["Secret plot", "Public lore", "Handout"]);
    expect(await listed(editor)).toEqual(["Secret plot", "Public lore", "Handout"]);
    expect(await listed(reader)).toEqual(["Public lore", "Handout"]);
    expect(await listed(other)).toEqual(["Public lore"]);
    // file.owner: who created each note.
    expect((await as<Note>(reader, "notes.get", { noteId: ids.Index })).html).toContain(
        `<span class="md-query-values">${owner.username}</span>`,
    );

    await as(owner, "spaces.describe", { spaceId, description: query });
    const described = async (user: TestUser) => (await as<{ html: string }>(user, "spaces.get", { spaceId })).html;
    expect(await described(owner)).toContain(">Secret plot</a>");
    expect(await described(other)).not.toContain("Secret plot");
    expect(await described(other)).toContain(">Public lore</a>");
});

test("vars and = values read only the notes the reader may see", async () => {
    await create("Hoard", { visibility: "private", body: "```vars\nGold = 1000\n```" });
    await create("Purse", { visibility: "members", body: "```vars\nGold = 7\n```" });
    const body = [
        "Hoard `= [[Hoard]].Gold`, purse `= [[Purse]].Gold`, total `= Total`.",
        "",
        "```vars",
        "Total = default([[Hoard]].Gold, 0) + [[Purse]].Gold",
        "```",
    ].join("\n");
    await create("Sums", { visibility: "members", body });
    const html = async (user: TestUser) => (await as<Note>(user, "notes.get", { noteId: ids.Sums })).html;
    const owners = await html(owner);
    expect(owners).toContain('Hoard <span class="md-value">1000</span>, purse <span class="md-value">7</span>');
    expect(owners).toContain('total <span class="md-value">1007</span>');
    const readers = await html(reader);
    expect(readers).toContain(
        'Hoard <span class="md-value md-value-empty">—</span>, purse <span class="md-value">7</span>',
    );
    expect(readers).toContain('total <span class="md-value">7</span>');
});

test("controls: the page's notes are the reader's, no source names a hidden note, only editors save", async () => {
    const body = [
        "```controls",
        "property: Speed",
        "min: 0",
        "max: 10",
        "```",
        "",
        "Mine `= Speed * 2`, the plot's `= [[Secret plot]].file.title`.",
    ].join("\n");
    await create("Dials", { visibility: "members", body, properties: [{ key: "Speed", value: "3" }] });

    // What a page recomputes with: the notes the caller may read, never their bodies.
    const context = async (user: TestUser) =>
        (await as<{ title: string; body?: string }[]>(user, "notes.context", { spaceId }))
            .map((note) => note.title)
            .sort();
    expect(await context(reader)).toEqual(await visibleTitles(reader));
    expect(await context(owner)).toEqual(await visibleTitles(owner));
    expect(await outcome(outsider, "notes.context", { spaceId })).toBe("NOT_FOUND");
    const one = (await as<Record<string, unknown>[]>(reader, "notes.context", { spaceId }))[0] ?? {};
    expect(Object.keys(one)).not.toContain("body");

    // Each computed part carries its source for the browser, unless it names a note the
    // reader may not see: then the server's rendering stays, and the title stays out.
    const readers = (await as<Note>(reader, "notes.get", { noteId: ids.Dials })).html;
    expect(readers).toContain('data-computed="value" data-source="Speed * 2"');
    expect(readers).toContain('data-computed="controls"');
    expect(readers).not.toContain("Secret plot");
    const owners = (await as<Note>(owner, "notes.get", { noteId: ids.Dials })).html;
    expect(owners).toContain('data-source="[[Secret plot]].file.title"');

    // Saving: editors only, that note only, the properties its controls set only, against its version.
    const version = async (noteId = ids.Dials) =>
        (await as<{ version: number }>(owner, "notes.get", { noteId })).version;
    const save = (user: TestUser, key: string, baseVersion: number, noteId = ids.Dials) =>
        outcome(user, "notes.setProperties", { noteId, baseVersion, properties: [{ key, value: "7" }] });
    expect(await save(reader, "Speed", await version())).toBe("FORBIDDEN");
    expect(await save(outsider, "Speed", await version())).toBe("NOT_FOUND");
    expect(await save(editor, "Gold", await version())).toBe("INVALID_INPUT");
    expect(await save(editor, "Speed", (await version()) - 1)).toBe("CONFLICT");
    // Another note, whose controls set nothing.
    expect(await save(editor, "Speed", await version(ids["Public lore"]), ids["Public lore"])).toBe("INVALID_INPUT");
    const before = await version();
    expect(await save(editor, "Speed", before)).toBe("ok");
    const after = await as<Note & { version: number; properties: { key: string; value: string }[] }>(
        owner,
        "notes.get",
        {
            noteId: ids.Dials,
        },
    );
    expect(after.version).toBe(before + 1);
    expect(after.properties).toEqual([{ key: "Speed", value: "7" }]);
    expect(after.html).toContain(
        'Mine <span class="md-computed" data-computed="value" data-source="Speed * 2"><span class="md-value">14</span>',
    );
});

test("a site admin has no say in someone else's space", async () => {
    const { setRole } = await import("@numsgil/framework/db");
    expect(await setRole(database.db, outsider.username, "admin")).toBe(true);
    expect(await outcome(outsider, "spaces.get", { spaceId })).toBe("NOT_FOUND");
});
