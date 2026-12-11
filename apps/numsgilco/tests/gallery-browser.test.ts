// The Gallery and renders in notes, in a browser: the grid, the lightbox and its info panel,
// deleting with a confirmation, the sidebar's filters, and a note's render opening the lightbox.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { folderStorage } from "../server/storage.ts";
import { ulid } from "../server/ulid.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";
import { startFakeTams, type FakeTams } from "./fake-tams.ts";

const files = join(import.meta.dir, "..", ".data", "test-files", `gallery-${crypto.randomUUID()}`);

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let fake: FakeTams;
let view: Bun.WebView;
let owner: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    fake = await startFakeTams();
    server = startServer({
        port: 0,
        db: database.db,
        storage: folderStorage(files),
        discord: fakeDiscord.login,
        tams: fake.tams,
        tamsPollMs: 20,
    });
    owner = await signUp(server.url);
    view = new Bun.WebView({ width: 1280, height: 900 });
    await logInView(view, server.url, owner, "/");
}, 30_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await fake.stop();
    await database.drop();
    await rm(files, { recursive: true, force: true });
});

async function waitFor(script: string, timeoutMs = 4000, on = view): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await on.evaluate(script)) return;
        await Bun.sleep(50);
    }
    const page = await on.evaluate("location.pathname + location.search");
    const text = await on.evaluate("document.querySelector('main')?.textContent?.slice(0, 300)");
    throw new Error(`Timed out waiting for: ${script}; at ${page}, showing: ${text}`);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const count = (selector: string) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
const click = (selector: string) => view.evaluate(`(${q(selector)}.click(), true)`);

/** A call made in the app (no MCP): its render ids. */
async function generate(prompt: string, n = 1): Promise<string[]> {
    const response = await call(server.url, owner, "renders.generate", { prompt, count: n });
    const answer = (await response.json()) as { renders: { id: string }[] };
    return answer.renders.map((render) => render.id);
}

test("the Gallery lists the renders; the lightbox shows one, its info, and deletes it once confirmed", async () => {
    await generate("a quiet harbor at dawn", 2);
    await view.navigate(new URL("/gallery", server.url).href);
    await waitFor(`${count("#gallery [data-render]")} === 2`);
    expect(await view.evaluate(`${q("#scope-name")}.textContent`)).toBe("Gallery");

    await click("#gallery [data-render]");
    await waitFor(`${q("#gallery-lightbox")}.matches(':modal')`);
    await click("#gallery-lightbox [data-lightbox=info]");
    await waitFor(`${q("#render-prompt")}?.textContent === 'a quiet harbor at dawn'`);
    expect(await view.evaluate(`${q("#render-info")}.textContent.includes('numsgil.co')`)).toBe(true);

    // Cancel keeps it; Delete deletes this render only.
    await click("#delete-render");
    await waitFor(`${q("#confirm-delete")}.matches(':modal')`);
    await click("#confirm-delete button[value='']");
    await waitFor(`!${q("#confirm-delete")}.open`);
    expect(await view.evaluate(count("#gallery [data-render]"))).toBe(2);
    await click("#delete-render");
    await waitFor(`${q("#confirm-delete")}.matches(':modal')`);
    await click("#confirm-delete button[value='delete']");
    await waitFor(`${count("#gallery [data-render]")} === 1`);
    await view.press("Escape");
});

test("the sidebar filters by month; Gallery is in the scope menu, All spaces is not", async () => {
    await view.navigate(new URL("/gallery", server.url).href);
    await waitFor(`${count("#gallery [data-render]")} >= 1`);
    // No claude.ai renders: the Gallery shows every client's, and its month links say so.
    const month = new Date().toISOString().slice(0, 7);
    const href = `/gallery?client=*&month=${month}`;
    await click(`nav a[href='${href}']`);
    await waitFor(`location.search === '?client=*&month=${month}' && ${count("#gallery [data-render]")} >= 1`);
    // The sidebar changes with the grid, once its first page is in.
    await waitFor(`${q(`nav a[href='${href}']`)}.getAttribute('aria-current') === 'page'`);
    const menu = await view.evaluate(`[...document.querySelectorAll('#scope a')].map((a) => a.textContent).join('|')`);
    expect(String(menu)).toContain("Gallery");
    expect(String(menu)).not.toContain("All spaces");
});

test("a note's render opens the lightbox on the original", async () => {
    const [id] = await generate("a lighthouse");
    const space = (await (await call(server.url, owner, "spaces.create", { name: "Coast" })).json()) as { id: string };
    const created = await call(server.url, owner, "notes.create", {
        spaceId: space.id,
        fields: {
            title: "Lighthouse",
            body: `![[render:${id}]]`,
            parentId: null,
            tags: [],
            properties: [],
            visibility: "private",
            sharedWith: [],
        },
    });
    const note = (await created.json()) as { id: string };
    await view.navigate(new URL(`/spaces/${space.id}/notes/${note.id}`, server.url).href);
    await waitFor(`!!${q(`a.render-open[data-render='${id}']`)}`);
    await click(`a.render-open[data-render='${id}']`);
    await waitFor(`!!document.querySelector('dialog:modal img[src$="/renders/${id}.png"]')`);
    // Readers never see the prompt: no info button there.
    expect(await view.evaluate("!!document.querySelector('dialog:modal [data-lightbox=info]')")).toBe(false);
    await view.press("Escape");
}, 15_000);

async function ownerId(): Promise<number> {
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${owner.username}`;
    return row?.id ?? 0;
}

test("with claude.ai renders, the Gallery opens on them; All clients and the others are in the sidebar", async () => {
    const [id] = await generate("a sunlit meadow");
    await database.db`
        update generations set client_host = 'claude.ai'
        where id = (select generation_id from generation_images where id = ${id ?? ""})`;
    await view.navigate(new URL("/gallery", server.url).href);
    await waitFor(`${count("#gallery [data-render]")} === 1 && !!${q(`#gallery [data-render='${id}']`)}`);
    expect(await view.evaluate(`${q("nav a[href='/gallery?client=claude.ai']")}.getAttribute('aria-current')`)).toBe(
        "page",
    );
    await click("nav a[href='/gallery?client=*']");
    await waitFor(`${count("#gallery [data-render]")} >= 3`);
    // The app's own (no client) are numsgil.co, alone.
    await click("nav a[href='/gallery?client=']");
    await waitFor(`${count("#gallery [data-render]")} >= 2 && !${q(`#gallery [data-render='${id}']`)}`);
    // A month keeps the client.
    const month = new Date().toISOString().slice(0, 7);
    expect(await view.evaluate(`!!${q(`nav a[href='/gallery?client=&month=${month}']`)}`)).toBe(true);
});

test("the grid loads more calls as it scrolls, keeping the cells it shows", async () => {
    // 150 calls of one render each, straight into the database (their files are not needed).
    const userId = await ownerId();
    const base = Date.parse("2026-01-01T00:00:00Z");
    for (let i = 0; i < 150; i++) {
        const callId = ulid(base + i * 1000);
        const renderId = ulid(base + i * 1000);
        await database.db`
            insert into generations (id, user_id, client_host, prompt, model, params, status, created_at, finished_at)
            values (${callId}, ${userId}, 'bulk.test', ${`bulk ${i}`}, 'm', '{}'::jsonb, 'done',
                ${new Date(base + i * 1000)}, ${new Date(base + i * 1000)})`;
        await database.db`
            insert into generation_images (id, generation_id, position, key, url, thumb_key, thumb_url, width, height, size)
            values (${renderId}, ${callId}, 0, ${`renders/${renderId}.png`}, '/none.png',
                ${`renders/${renderId}.thumb.webp`}, '/none.webp', 64, 64, 1)`;
    }
    await view.navigate(new URL("/gallery?client=bulk.test", server.url).href);
    await waitFor(`${count("#gallery [data-render]")} >= 60`);
    const first = await view.evaluate(count("#gallery [data-render]"));
    expect(Number(first)).toBeLessThan(150);
    await view.evaluate(`(${q("#gallery li")}.dataset.mark = "kept", true)`);
    for (let i = 0; i < 10 && Number(await view.evaluate(count("#gallery [data-render]"))) < 150; i++) {
        await view.evaluate("(window.scrollTo(0, document.documentElement.scrollHeight), true)");
        await Bun.sleep(300);
    }
    await waitFor(`${count("#gallery [data-render]")} === 150`);
    // The same cells, not a rebuilt grid; still scrolled down (no loading state in between).
    expect(await view.evaluate(`${q("#gallery li")}.dataset.mark`)).toBe("kept");
    expect(Number(await view.evaluate("window.scrollY"))).toBeGreaterThan(0);
}, 30_000);

test("on a phone, the info panel is under a portrait render, not under the picture", async () => {
    const [id] = await generate("a tall tower");
    const phone = new Bun.WebView({ width: 390, height: 800 });
    try {
        // WebViews share cookies: the phone is already logged in (logInView would log out first).
        await phone.navigate(new URL("/gallery?client=*", server.url).href);
        const render = q(`#gallery [data-render='${id}']`);
        await waitFor(`!!${render}`, 8000, phone);
        await phone.evaluate(`(${render}.click(), true)`);
        const info = q("#gallery-lightbox [data-lightbox=info]");
        await waitFor(`!!${info}`, 4000, phone);
        await phone.evaluate(`(${info}.click(), true)`);
        // Once the picture has loaded (its size then known), the panel starts where it ends.
        await waitFor(
            `(() => {
                const panel = ${q("#gallery-lightbox [data-lightbox=panel]")};
                const img = ${q("#gallery-lightbox img")};
                return !!panel && img.complete && img.naturalHeight > 0
                    && panel.getBoundingClientRect().top >= img.getBoundingClientRect().bottom - 1;
            })()`,
            4000,
            phone,
        );
    } finally {
        phone.close();
    }
}, 30_000);
