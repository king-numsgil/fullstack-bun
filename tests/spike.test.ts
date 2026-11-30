import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@/framework/db/testing.ts";
import { startServer } from "../server.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    view = new Bun.WebView({ width: 800, height: 600, console: globalThis.console });
    await view.navigate(server.url.href);
});

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<unknown> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const value = await view.evaluate(script);
        if (value) {
            return value;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

test("Solid renders the app", async () => {
    const text = await waitFor("document.querySelector('#counter')?.textContent");
    expect(text).toBe("Clicked 0 times");
});

test("Solid events and signals update the DOM", async () => {
    await view.click("#counter");
    await view.click("#counter");
    const text = await waitFor("document.querySelector('#counter')?.textContent === 'Clicked 2 times' && 'ok'");
    expect(text).toBe("ok");
});

test("Panda styles and tokens are applied", async () => {
    const background = await view.evaluate("getComputedStyle(document.querySelector('#counter')).backgroundColor");
    expect(background).toBe("rgb(21, 101, 192)");
    const className = await view.evaluate("document.querySelector('#counter').className");
    expect(className).toContain("bg_brand");
});

test("API route sits next to the SPA", async () => {
    const response = await fetch(new URL("/api/health", server.url));
    expect(await response.json()).toEqual({ ok: true });
    const fallback = await fetch(new URL("/some/client/route", server.url));
    expect(await fallback.text()).toContain('<div id="root">');
});
