// Image generation through a fake Tensor.Art: the tools over MCP (a plain call, a task),
// what is kept (PNG, thumbnail, rows), failures deleted, and the Gallery's procedures.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createTestDatabase, grantAccessToken, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { createRenders } from "../server/renders/jobs.ts";
import { readPng } from "../server/renders/png.ts";
import { folderStorage, type Storage } from "../server/storage.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";
import { RENDER_SIZE, startFakeTams, type FakeTams } from "./fake-tams.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let storage: Storage;
let fake: FakeTams;
let maker: TestUser;
let other: TestUser;
const clients: Client[] = [];

const url = (path: string) => new URL(path, server.url);

beforeAll(async () => {
    database = await createTestDatabase();
    fake = await startFakeTams();
    storage = folderStorage(join(import.meta.dir, "..", ".data", "test-files", `renders-${crypto.randomUUID()}`));
    server = startServer({
        port: 0,
        db: database.db,
        discord: fakeDiscord.login,
        storage,
        tams: fake.tams,
        tamsPollMs: 20,
    });
    [maker, other] = await Promise.all([signUp(server.url), signUp(server.url)]);
});

afterAll(async () => {
    for (const client of clients) await client.close();
    await server.stop(true);
    await fake.stop();
    await database.drop();
});

async function userId(user: TestUser): Promise<number> {
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${user.username}`;
    return row?.id ?? 0;
}

async function tokenOf(user: TestUser): Promise<string> {
    return grantAccessToken(database.db, await userId(user), url("/mcp").href);
}

/** An MCP client signed in as `user`, on protocol 2026-07-28 (no tasks: the SDK takes none). */
async function clientAs(user: TestUser): Promise<Client> {
    const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(url("/mcp"), {
            requestInit: { headers: { Authorization: `Bearer ${await tokenOf(user)}` } },
        }),
    );
    return client;
}

type Block = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

async function generate(client: Client, args: Record<string, unknown>) {
    const result = await client.callTool({ name: "generate", arguments: args }, { timeout: 30_000 });
    const content = result.content as Block[];
    return {
        isError: result.isError === true,
        text: content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join(""),
        images: content.flatMap((block) => (block.type === "image" ? [block] : [])),
    };
}

/** The ids of the renders an answer names. */
const renderIds = (text: string): string[] => [...text.matchAll(/render ([0-9A-Z]{26}):/g)].map((m) => m[1] ?? "");

test("generate renders, keeps PNGs and thumbnails, and shows the model a preview of each", async () => {
    const client = await clientAs(maker);
    const answer = await generate(client, { prompt: "a goblin tinkerer", count: 2 });
    expect(answer.isError).toBe(false);
    expect(answer.text).toContain("2 renders");
    const ids = renderIds(answer.text);
    expect(ids).toHaveLength(2);
    expect(answer.text).toContain(`![[render:${ids[0]}]]`);

    // Previews: JPEGs at most 1024 px on a side.
    expect(answer.images).toHaveLength(2);
    for (const image of answer.images) {
        expect(image.mimeType).toBe("image/jpeg");
        const size = await new Bun.Image(Uint8Array.fromBase64(image.data)).metadata();
        expect(size).toMatchObject({ format: "jpeg", width: 683, height: 1024 });
    }

    // Kept: a PNG (the first came as a JPEG) and a 512 px WebP thumbnail each.
    const rows = await database.db<{ key: string; thumbKey: string; width: number; seed: string }[]>`
        select key, thumb_key as "thumbKey", width, seed from generation_images order by position`;
    expect(rows.map((row) => row.seed)).toEqual(["1000", "1001"]);
    for (const row of rows) {
        expect(row.key).toMatch(/^renders\/[0-9A-Z]{26}\.png$/);
        expect(row.width).toBe(RENDER_SIZE.width);
        const png = await storage.get(row.key);
        expect(await new Bun.Image(png ?? new Uint8Array()).metadata()).toMatchObject({ format: "png" });
        const thumb = await storage.get(row.thumbKey);
        expect(await new Bun.Image(thumb ?? new Uint8Array()).metadata()).toMatchObject({
            format: "webp",
            width: 341,
            height: 512,
        });
    }
    const [call] = await database.db<{ clientHost: string; status: string; credits: number }[]>`
        select client_host as "clientHost", status, credits::float8 as credits from generations`;
    expect(call).toEqual({ clientHost: "client.test", status: "done", credits: 1.5 });
});

test("a call Tensor.Art refuses or fails is not kept, and the model reads why", async () => {
    const client = await clientAs(maker);
    const before = await database.db<{ n: number }[]>`select count(*)::int as n from generations`;
    const refused = await generate(client, { prompt: "REFUSE this" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("prompt refused");
    const failed = await generate(client, { prompt: "FAIL this" });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain("NSFW filter");
    const after = await database.db<{ n: number }[]>`select count(*)::int as n from generations`;
    expect(after[0]?.n).toBe(before[0]?.n ?? -1);
});

test("list_renders: one line per call, prompts cut short, paged with before; the Gallery's are the caller's only", async () => {
    const client = await clientAs(maker);
    const long = `a moonlit harbor, ${"lanterns and gulls, ".repeat(10)}ZEPHYR`;
    const [harbor] = renderIds((await generate(client, { prompt: long })).text);
    const list = async (args: Record<string, unknown>) => {
        const listed = await client.callTool({ name: "list_renders", arguments: args });
        return (listed.content as { text: string }[])[0]?.text ?? "";
    };
    const text = await list({ text: "harbor" });
    expect(text.split("\n")).toHaveLength(1);
    expect(text).toContain(`· render ${harbor}`);
    expect(text).toContain("a moonlit harbor, lanterns");
    expect(text).toContain("…");
    expect(text).not.toContain("ZEPHYR");
    expect(text).not.toContain("settings");

    // Pages: the newest, then what is older than its last call.
    const first = await list({ limit: 1 });
    const firstId = first.split(" ")[0] ?? "";
    expect(first).toMatch(new RegExp(`older: list_renders with before "${firstId}"`));
    const second = await list({ limit: 1, before: firstId });
    expect(second.split(" ")[0]).not.toBe(firstId);
    expect(second.split(" ")[0]! < firstId).toBe(true);

    const mine = (await (await call(server.url, maker, "renders.list", { limit: 100 })).json()) as {
        total: number;
        calls: { renders: unknown[] }[];
    };
    expect(mine.total).toBeGreaterThanOrEqual(2);
    const theirs = (await (await call(server.url, other, "renders.list", {})).json()) as { total: number };
    expect(theirs.total).toBe(0);
    const facets = (await (await call(server.url, maker, "renders.facets")).json()) as {
        clients: { client: string }[];
        months: { month: string }[];
    };
    expect(facets.clients.map((entry) => entry.client)).toEqual(["client.test"]);
    expect(facets.months).toHaveLength(1);
});

test("get_render gives the details and the picture, whole or in tiles cut from the right places", async () => {
    const client = await clientAs(maker);
    const [id] = renderIds((await generate(client, { prompt: "a tiled harbor", negative_prompt: "fog" })).text);
    const get = async (args: Record<string, unknown>) => {
        const result = await client.callTool({ name: "get_render", arguments: args });
        return { isError: result.isError === true, content: result.content as Block[] };
    };
    const images = (blocks: Block[]) => blocks.flatMap((block) => (block.type === "image" ? [block] : []));
    const sizeOf = (block: { data: string }) => new Bun.Image(Uint8Array.fromBase64(block.data)).metadata();

    // Whole: about what the model can see (1568 px on the long side).
    const whole = await get({ id });
    expect(whole.content[0]).toMatchObject({ type: "text" });
    const details = (whole.content[0] as { text: string }).text;
    expect(details).toContain("prompt: a tiled harbor");
    expect(details).toContain("negative prompt: fog");
    expect(details).toContain(`![[render:${id}]]`);
    expect(images(whole.content)).toHaveLength(1);
    expect(await sizeOf(images(whole.content)[0]!)).toMatchObject({ width: 1045, height: 1568 });

    // 2x2: four pieces of 600 x 900, each named before it, top left first.
    const grid = await get({ id, tiles: "2x2" });
    const tiles = images(grid.content);
    expect(tiles).toHaveLength(4);
    expect(grid.content[1]).toEqual({ type: "text", text: "Tile row 1 of 2, column 1 of 2:" });
    for (const tile of tiles) expect(await sizeOf(tile)).toMatchObject({ width: 600, height: 900 });
    // The fake's red grows to the right and its green downwards: each tile's middle says where it was cut.
    const middle = async (block: { data: string }) => {
        const png = await new Bun.Image(Uint8Array.fromBase64(block.data)).png().bytes();
        const pixels = readPng(png);
        if (!pixels) throw new Error("unreadable tile");
        const at = (450 * pixels.width + 300) * pixels.channels;
        return { red: pixels.data[at] ?? 0, green: pixels.data[at + 1] ?? 0 };
    };
    const [topLeft, topRight, bottomLeft] = await Promise.all(tiles.slice(0, 3).map(middle));
    expect(topLeft?.red).toBeLessThan(80);
    expect(topLeft?.green).toBeLessThan(80);
    expect(topRight?.red).toBeGreaterThan(170);
    expect(bottomLeft?.green).toBeGreaterThan(170);

    // 3x3: nine; someone else's render is not found.
    expect(images((await get({ id, tiles: "3x3" })).content)).toHaveLength(9);
    const asOther = await clientAs(other);
    const theirs = await asOther.callTool({ name: "get_render", arguments: { id } });
    expect(theirs.isError).toBe(true);
});

test("deleting a render keeps its call; deleting a call deletes every render; others' are not found", async () => {
    const client = await clientAs(maker);
    const answer = await generate(client, { prompt: "three moons", count: 2 });
    const [first, second] = renderIds(answer.text);
    const [row] = await database.db<{ generationId: string; key: string }[]>`
        select generation_id as "generationId", key from generation_images where id = ${first ?? ""}`;
    const callId = row?.generationId ?? "";

    expect((await call(server.url, other, "renders.remove", { id: first })).status).toBe(404);
    expect((await call(server.url, maker, "renders.remove", { id: first })).status).toBe(200);
    expect(await storage.get(row?.key ?? "")).toBeNull();
    const left = await database.db`select 1 from generations where id = ${callId}`;
    expect(left).toHaveLength(1);

    const [secondRow] = await database.db<{ key: string; thumbKey: string }[]>`
        select key, thumb_key as "thumbKey" from generation_images where id = ${second ?? ""}`;
    expect((await call(server.url, other, "renders.removeCall", { id: callId })).status).toBe(404);
    expect((await call(server.url, maker, "renders.removeCall", { id: callId })).status).toBe(200);
    expect(await storage.get(secondRow?.key ?? "")).toBeNull();
    expect(await storage.get(secondRow?.thumbKey ?? "")).toBeNull();
    expect(await database.db`select 1 from generations where id = ${callId}`).toHaveLength(0);
});

test("a note shows a render in a space its maker owns; elsewhere, or once deleted, a placeholder", async () => {
    const asMaker = await clientAs(maker);
    const [id] = renderIds((await generate(asMaker, { prompt: "a lighthouse" })).text);
    const body = `Before.\n\n![[render:${id}|The lighthouse]]\n\nInline ![[render:${id}]] too, and [[render:${id}|a link]].`;

    // The maker's own space: shown.
    const mine = (await (await call(server.url, maker, "spaces.create", { name: "Coast" })).json()) as { id: string };
    const written = await asMaker.callTool({
        name: "write_file",
        arguments: { path: "/Coast/Lighthouse.md", content: body },
    });
    expect(written.isError).not.toBe(true);
    const html = async (user: TestUser, title: string) => {
        const [note] = await database.db<{ id: string }[]>`select id from notes where title = ${title}`;
        const detail = (await (await call(server.url, user, "notes.get", { noteId: note?.id })).json()) as {
            html: string;
        };
        return detail.html;
    };
    const shown = await html(maker, "Lighthouse");
    expect(shown).toContain('<figure class="render-embed">');
    expect(shown).toContain(`data-render="${id}"`);
    expect(shown).toContain('alt="The lighthouse"');
    // The thumbnail's own size: 341 x 512 for a 1200 x 1800 render.
    expect(shown).toContain('width="341" height="512"');
    expect(shown).toContain('class="render-open render-inline"');
    expect(shown).toContain('class="wikilink render-open"');
    expect(shown).not.toContain("render-missing");
    const rendered = await asMaker.callTool({ name: "render_note", arguments: { path: "/Coast/Lighthouse.md" } });
    expect((rendered.content as { text: string }[])[0]?.text).toContain(`![The lighthouse](/files/renders/${id}.png)`);

    // Another's space, where the maker edits: the same text shows the placeholder.
    const theirs = (await (await call(server.url, other, "spaces.create", { name: "Inland" })).json()) as {
        id: string;
    };
    await call(server.url, other, "spaces.members.add", {
        spaceId: theirs.id,
        username: maker.username,
        role: "editor",
    });
    await asMaker.callTool({ name: "write_file", arguments: { path: "/Inland/Borrowed.md", content: body } });
    const borrowed = await html(other, "Borrowed");
    expect(borrowed).not.toContain(`data-render="${id}"`);
    expect(borrowed).toContain('<p class="render-missing">');
    expect(borrowed).toContain("Render unavailable");

    // Deleted: the note's text stays, the page shows the placeholder.
    expect((await call(server.url, maker, "renders.remove", { id })).status).toBe(200);
    expect(await html(maker, "Lighthouse")).toContain('<p class="render-missing">');
    const [note] = await database.db<{ body: string }[]>`select body from notes where title = 'Lighthouse'`;
    expect(note?.body).toContain(`![[render:${id}|The lighthouse]]`);
    expect(mine.id).toBeTruthy();
});

/** A raw 2026 tools/call or tasks/get that declares tasks (the SDK client cannot take a task). */
let rpcId = 1;
async function taskRpc(token: string, method: string, params: Record<string, unknown>) {
    const meta = {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": { name: "raw", version: "1" },
        "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/tasks": {} } },
    };
    const name = typeof params.name === "string" ? params.name : params.taskId;
    const response = await fetch(url("/mcp"), {
        method: "POST",
        headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
            "mcp-method": method,
            "mcp-protocol-version": "2026-07-28",
            ...(typeof name === "string" ? { "mcp-name": name } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: { ...params, _meta: meta } }),
    });
    return (await response.json()) as {
        result?: { resultType?: string; taskId?: string; status?: string; statusMessage?: string; result?: unknown };
    };
}

test("as a task: answered at once, rendering on the server, polled to the renders", async () => {
    const token = await tokenOf(maker);
    const created = await taskRpc(token, "tools/call", { name: "generate", arguments: { prompt: "HOLD the dragon" } });
    expect(created.result).toMatchObject({ resultType: "task", status: "working" });
    const taskId = created.result?.taskId ?? "";
    const get = () => taskRpc(token, "tasks/get", { taskId }).then((answer) => answer.result);
    for (let i = 0; i < 50 && (await get())?.statusMessage !== "Rendering on Tensor.Art"; i++) await Bun.sleep(20);
    expect(await get()).toMatchObject({ status: "working", statusMessage: "Rendering on Tensor.Art" });

    fake.release();
    for (let i = 0; i < 100 && (await get())?.status === "working"; i++) await Bun.sleep(20);
    const done = await get();
    expect(done?.status).toBe("completed");
    const content = (done?.result as { content: Block[] }).content;
    expect(content[0]).toMatchObject({ type: "text" });
    expect(content[1]).toMatchObject({ type: "image", mimeType: "image/jpeg" });
});

test("after a restart, a call left working is followed to its end; one TAMS never had is dropped", async () => {
    const id = await userId(maker);
    const job = await fake.tams.submit({
        prompt: "left behind",
        negativePrompt: "",
        model: "1",
        seed: -1,
        steps: 1,
        cfgScale: 7,
        sampler: "Euler a",
        width: 832,
        height: 1216,
        clipSkip: 2,
        count: 1,
        loras: [],
        embeddings: [],
        upscale: null,
    });
    await database.db`
        insert into generations (id, user_id, prompt, model, params, tams_job_id)
        values ('01KAAAAAAAAAAAAAAAAAAAAAAA', ${id}, 'left behind', '1', '{}'::jsonb, ${job.id}),
            ('01KAAAAAAAAAAAAAAAAAAAAAAB', ${id}, 'never sent', '1', '{}'::jsonb, null)`;
    const renders = createRenders({ db: database.db, storage, tams: fake.tams, pollMs: 20 });
    expect(await renders.resume()).toBe(1);
    const outcome = await renders.outcome(id, "01KAAAAAAAAAAAAAAAAAAAAAAA", 5000);
    expect(outcome?.ok).toBe(true);
    expect(await database.db`select 1 from generations where id = '01KAAAAAAAAAAAAAAAAAAAAAAB'`).toHaveLength(0);
});
