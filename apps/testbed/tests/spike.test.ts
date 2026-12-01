import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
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

test("Panda recipes and semantic tokens follow the theme", async () => {
    const className = await view.evaluate("document.querySelector('#counter').className");
    expect(className).toContain("button--tone_primary");
    // The accent color, dark then light (the framework's design/colors.ts). Buttons transition
    // their background, so wait for the new color rather than reading it at once.
    const background = "getComputedStyle(document.querySelector('#counter')).backgroundColor";
    await view.evaluate("document.documentElement.dataset.theme = 'dark'");
    await waitFor(`${background} === 'rgb(134, 207, 106)'`);
    await view.evaluate("document.documentElement.dataset.theme = 'light'");
    await waitFor(`${background} === 'rgb(61, 125, 42)'`);
    await view.evaluate("delete document.documentElement.dataset.theme");
});

test("API route sits next to the SPA", async () => {
    const response = await fetch(new URL("/api/health", server.url));
    expect(await response.json()).toEqual({ ok: true });
    const fallback = await fetch(new URL("/some/client/route", server.url));
    expect(await fallback.text()).toContain('<div id="root">');
});
