import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";

// The design system's toasts on /styleguide: toast() into the Toaster, a button that acts
// and closes, three at most, across the window on a phone.

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    view = new Bun.WebView({ width: 1280, height: 900 });
    await view.navigate(new URL("/styleguide", server.url).href);
    await waitFor("!!document.querySelector('#toaster')");
}, 15_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

/** Clicks the first button whose text is `text`, by script (no scrolling needed). */
const press = (text: string) =>
    view.evaluate(
        `([...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)}).click(), true)`,
    );
const toasts = "[...document.querySelectorAll('#toaster li')].map((li) => li.textContent)";
const crates = "document.querySelector('#toaster').closest('section').textContent.match(/has (\\d+) crates/)[1]";

test("the toaster is an open popover, empty until a toast comes", async () => {
    expect(await view.evaluate("document.querySelector('#toaster').matches(':popover-open')")).toBe(true);
    expect(await view.evaluate(`${toasts}.length`)).toBe(0);
});

test("its button closes the toast and runs the action", async () => {
    await press("Smash a crate");
    await waitFor(`${crates} === "11" && ${toasts}.length === 1`);
    await press("Undo");
    await waitFor(`${crates} === "12" && ${toasts}.length === 0`);
});

test("three at most: a fourth pushes out the oldest; Close closes one", async () => {
    await press("Danger, until closed");
    await press("Warning");
    await press("Warning");
    await press("Smash a crate");
    await waitFor(`${toasts}.length === 3`);
    const shown = (await view.evaluate(toasts)) as string[];
    expect(shown[0]).toContain("restless");
    expect(shown[2]).toContain("lost a crate");
    await view.evaluate("(document.querySelector('#toaster li button[aria-label=Close]').click(), true)");
    await waitFor(`${toasts}.length === 2`);
    await press("Undo");
    await waitFor(`${toasts}.length === 1`);
});

test("a toast with a key replaces the one showing with that key, in place", async () => {
    await waitFor(`${toasts}.length === 0`, 12_000);
    await press("Warning");
    await press("One that changes");
    await waitFor(`${toasts}.join("|") === "The court is restless.|A herald approaches…"`);
    await waitFor(`${toasts}.join("|") === "The court is restless.|The herald has arrived."`);
}, 20_000);

test("on a phone they span the window's width", async () => {
    await view.resize(500, 800);
    await press("Warning");
    await waitFor(`${toasts}.length >= 1`);
    const width = await view.evaluate("document.querySelector('#toaster').getBoundingClientRect().width");
    expect(width).toBeGreaterThan(500 - 2 * 16 - 20);
    await view.resize(1280, 900);
});
