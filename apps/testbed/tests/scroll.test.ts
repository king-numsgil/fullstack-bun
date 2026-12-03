// Scroll positions across navigation (router/scroll.ts): a new page starts at the top; Back,
// Forward and a reload return to where the page was, even when its data arrives after the
// history change.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { logInView, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let user: TestUser;
const COUNT = 120;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    user = await signUp(server.url);
    // A list long enough to scroll.
    for (let i = 0; i < COUNT; i++) {
        await fetch(new URL("/api/todos/add", server.url), {
            method: "POST",
            headers: { Cookie: user.cookie },
            body: JSON.stringify({ title: `todo ${i}` }),
        });
    }
    view = new Bun.WebView();
    await logInView(view, server.url, user, "/");
}, 30_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) return;
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}; at ${await view.evaluate("location.pathname + ' ' + scrollY")}`);
}

const listShown = `location.pathname === "/todos" && document.querySelectorAll("#todos li").length === ${COUNT}`;
const scrolledTo = (y: number) => `Math.abs(scrollY - ${y}) <= 1`;
let saved = 0;

test("Back returns to where the page was scrolled, once its data has arrived", async () => {
    await view.click("nav a[href='/todos']");
    await waitFor(listShown);
    saved = Number(await view.evaluate("(scrollTo(0, 1500), scrollY)"));
    expect(saved).toBeGreaterThan(1000);
    // Recorded on scroll: let the event land.
    await waitFor(scrolledTo(saved));

    // A new page starts at the top.
    await view.evaluate(`(document.querySelector("nav a[href='/']").click(), true)`);
    await waitFor(`location.pathname === "/" && scrollY === 0`);

    // The list's loader runs again on the way back: the position comes back after it.
    await view.evaluate("(history.back(), true)");
    await waitFor(`${listShown} && ${scrolledTo(saved)}`);
});

test("Forward returns to the top of the page that was never scrolled", async () => {
    await view.evaluate("(history.forward(), true)");
    await waitFor(`location.pathname === "/" && scrollY === 0`);
    await view.evaluate("(history.back(), true)");
    await waitFor(`${listShown} && ${scrolledTo(saved)}`);
});

test("a reload keeps the position", async () => {
    // Marked, so the check below cannot pass on the page before the reload.
    await view.evaluate("(window.__beforeReload = true, location.reload(), true)");
    await waitFor(`!window.__beforeReload && ${listShown} && ${scrolledTo(saved)}`, 10_000);
});

test("scrolling during a restore wins over it", async () => {
    await view.evaluate(`(document.querySelector("nav a[href='/']").click(), true)`);
    await waitFor(`location.pathname === "/" && scrollY === 0`);
    // Back, and the reader scrolls just after: this listener runs after the router's own
    // (registered first), so the restore has started and is still waiting for the list.
    await view.evaluate(
        `(addEventListener("popstate", () => setTimeout(() => dispatchEvent(new WheelEvent("wheel"))), { once: true }), history.back(), true)`,
    );
    await waitFor(listShown);
    await Bun.sleep(500);
    expect(await view.evaluate(scrolledTo(saved))).toBe(false);
});

test("an entry from outside the router starts at the top once, and leaves later scrolls alone", async () => {
    await waitFor(listShown);
    // A history entry the router never made (no key), reached by popstate, like a link from
    // another script. The top needs no waiting: the page scrolled 50 ms later must stay put
    // (a restore loop used to pull it back up while the page settled).
    await view.evaluate(`(
        scrollTo(0, 600),
        addEventListener("popstate", () => setTimeout(() => scrollTo(0, 800), 50), { once: true }),
        history.pushState(null, "", "/todos"),
        dispatchEvent(new PopStateEvent("popstate")),
        true
    )`);
    await waitFor(scrolledTo(800));
    await Bun.sleep(500);
    expect(await view.evaluate("scrollY")).toBe(800);
});
