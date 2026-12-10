// The Gallery and renders in notes, in a browser: the grid, the lightbox and its info panel,
// deleting with a confirmation, the sidebar's filters, and a note's render opening the lightbox.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { folderStorage } from "../server/storage.ts";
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

async function waitFor(script: string, timeoutMs = 4000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) return;
        await Bun.sleep(50);
    }
    const page = await view.evaluate("location.pathname + location.search");
    throw new Error(`Timed out waiting for: ${script}; at ${page}`);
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
    const month = new Date().toISOString().slice(0, 7);
    await click(`nav a[href='/gallery?month=${month}']`);
    await waitFor(`location.search === '?month=${month}' && ${count("#gallery [data-render]")} >= 1`);
    expect(await view.evaluate(`${q(`nav a[href='/gallery?month=${month}']`)}.getAttribute('aria-current')`)).toBe(
        "page",
    );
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
