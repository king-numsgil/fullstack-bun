import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { startServer } from "../server.ts";
import { logInView, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let user: TestUser;
const ids: number[] = [];
const titles: string[] = [];

async function addTodo(title: string): Promise<number> {
    const response = await fetch(new URL("/api/todos/add", server.url), {
        method: "POST",
        headers: { Cookie: user.cookie },
        body: JSON.stringify({ title }),
    });
    return (await response.json()).id;
}

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    user = await signUp(server.url);
    for (const title of [`first ${crypto.randomUUID().slice(0, 6)}`, `second ${crypto.randomUUID().slice(0, 6)}`]) {
        titles.push(title);
        ids.push(await addTodo(title));
    }
    view = new Bun.WebView();
    // Logged in, so the todo page shows its toggle button.
    await logInView(view, server.url, user, "/");
});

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
    throw new Error(`Timed out waiting for: ${script}; at ${await view.evaluate("location.pathname")}`);
}

const text = (selector: string) =>
    view.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const detailIs = (title: string | undefined) =>
    `document.querySelector('#todo-detail-title')?.textContent === ${JSON.stringify(title)}`;
/** Marks an element so a later check can tell whether it was kept or re-created. */
const mark = (selector: string) =>
    view.evaluate(`(document.querySelector(${JSON.stringify(selector)}).dataset.mark = "kept", true)`);
const isMarked = (selector: string) =>
    view.evaluate(`document.querySelector(${JSON.stringify(selector)})?.dataset.mark === "kept"`);
/** A history change the router picks up through popstate, like a link from outside the app. */
const pushPath = (path: string) =>
    view.evaluate(
        `(history.pushState(null, "", ${JSON.stringify(path)}), dispatchEvent(new PopStateEvent("popstate")), true)`,
    );

test("links navigate without a page load; the root layout stays", async () => {
    await view.navigate(server.url.href);
    await waitFor("!!document.querySelector('#counter')");
    await view.evaluate("(window.__samePage = true)");
    await mark("nav");

    await view.click("nav a[href='/todos']");
    await waitFor("location.pathname === '/todos' && !!document.querySelector('#todos li')");
    expect(await view.evaluate("window.__samePage === true")).toBe(true);
    expect(await isMarked("nav")).toBe(true);
    expect(await view.evaluate("document.querySelector(\"nav a[href='/todos']\").getAttribute('aria-current')")).toBe(
        "page",
    );
});

test("a page with children shows its outlet's empty state at its own URL", async () => {
    expect(await text("#todos-index")).toBe("Pick a todo to see it here.");
});

test("child routes render in the outlet while the layout and its live list stay mounted", async () => {
    await mark("#todos");
    await view.click(`#todos a[href='/todos/${ids[0]}']`);
    await waitFor(`location.pathname === '/todos/${ids[0]}' && ${detailIs(titles[0])}`);
    expect(await isMarked("#todos")).toBe(true);
    expect(await view.evaluate("!!document.querySelector('#todos-index')")).toBe(false);

    await view.click(`#todos a[href='/todos/${ids[1]}']`);
    await waitFor(detailIs(titles[1]));
    expect(await isMarked("#todos")).toBe(true);
});

test("the live loader updates the page after a mutation", async () => {
    expect(await text("#todo-toggle")).toBe("Mark as done");
    await view.click("#todo-toggle");
    await waitFor("document.querySelector('#todo-toggle')?.textContent === 'Mark as not done'");
});

test("the parent's live loader keeps updating after its children change", async () => {
    // The list's loader started on /todos; two child navigations later it must still be
    // subscribed, so the toggle above strikes its row through without a reload.
    await waitFor(
        `getComputedStyle(document.querySelector("#todos a[href='/todos/${ids[1]}']").closest("li")).textDecorationLine === "line-through"`,
    );
});

test("changing params keeps the page itself mounted", async () => {
    await mark("article");
    await pushPath(`/todos/${ids[0]}`);
    await waitFor(detailIs(titles[0]));
    expect(await isMarked("article")).toBe(true);
});

test("back and forward buttons work", async () => {
    // Bun.WebView's goBack() waits for a page load, which client-side history entries
    // never fire, so this drives history.back()/forward(): the same popstate a back button sends.
    await view.evaluate("(history.back(), true)");
    await waitFor(detailIs(titles[1]));
    await view.evaluate("(history.back(), true)");
    await waitFor(detailIs(titles[0]));
    await view.evaluate("(history.forward(), true)");
    await waitFor(detailIs(titles[1]));
});

test("a failing loader shows the route's error boundary; layouts stay", async () => {
    await pushPath("/todos/not-a-number");
    await waitFor("document.querySelector('#todo-error')?.textContent.includes('Invalid todo (INVALID_INPUT)')");
    expect(await isMarked("#todos")).toBe(true);
    expect(await isMarked("nav")).toBe(true);
});

test("retry re-runs the loader", async () => {
    // The next id the server will hand out does not exist yet.
    const nextId = (await addTodo(`probe ${crypto.randomUUID().slice(0, 6)}`)) + 1;
    await pushPath(`/todos/${nextId}`);
    await waitFor("document.querySelector('#todo-error')?.textContent.includes('does not exist')");

    const title = `late ${crypto.randomUUID().slice(0, 6)}`;
    expect(await addTodo(title)).toBe(nextId);
    // At the default 800px the detail pane stacks below the list, out of view.
    await view.scrollTo("#todo-retry");
    await view.click("#todo-retry");
    await waitFor(detailIs(title));
});

test("leaving a section unmounts its layout", async () => {
    await view.click("nav a[href='/']");
    await waitFor("!!document.querySelector('#counter')");
    expect(await view.evaluate("!!document.querySelector('#todos')")).toBe(false);
    expect(await isMarked("nav")).toBe(true);
});

test("deep links load the whole chain; unknown paths render inside the root layout", async () => {
    await view.navigate(new URL(`/todos/${ids[1]}`, server.url).href);
    await waitFor(`${detailIs(titles[1])} && !!document.querySelector('#todos li')`);

    await view.navigate(new URL("/no/such/page", server.url).href);
    await waitFor("document.querySelector('#not-found')?.textContent === 'Nothing at /no/such/page'");
    expect(await view.evaluate("!!document.querySelector('nav')")).toBe(true);
});

test("a late answer for the previous params neither shows nor steals the live subscription", async () => {
    await view.navigate(new URL("/todos", server.url).href);
    await waitFor("!!document.querySelector('#todos li')");
    // Holds back the next todos.get call the page sends, so that its answer arrives
    // after the one for the params that replaced it.
    await view.evaluate(`(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
            if (window.__hold && typeof data === "string" && data.includes('"todos.get"')) {
                window.__hold = false;
                window.__release = () => send.call(this, data);
                return;
            }
            return send.call(this, data);
        };
        window.__hold = true;
        return true;
    })()`);

    await pushPath(`/todos/${ids[0]}`);
    await waitFor("typeof window.__release === 'function'");
    await pushPath(`/todos/${ids[1]}`);
    await waitFor(detailIs(titles[1]));
    const toggleText = await text("#todo-toggle");

    await view.evaluate("(window.__release(), true)");
    // Let the late answer land, and any (un)subscribe it sends reach the server.
    await Bun.sleep(200);
    expect(await view.evaluate(detailIs(titles[1]))).toBe(true);

    // The page still follows the todo it shows.
    const toggled = await fetch(new URL("/api/todos/toggle", server.url), {
        method: "POST",
        headers: { Cookie: user.cookie },
        body: JSON.stringify({ id: ids[1] }),
    });
    expect(toggled.status).toBe(200);
    await waitFor(`document.querySelector('#todo-toggle')?.textContent !== ${JSON.stringify(toggleText)}`, 2000);
});

test("the document title follows the deepest route, from its loader's data, and comes back on leaving", async () => {
    const title = `titled ${crypto.randomUUID().slice(0, 6)}`;
    const id = await addTodo(title);
    const titleIs = (expected: string) => `document.title === ${JSON.stringify(expected)}`;

    await view.navigate(new URL(`/todos/${id}`, server.url).href);
    await waitFor(titleIs(`${title} · Todos`));
    // One <title> in the head, not one per route that set it (index.html's included).
    expect(await view.evaluate("document.head.querySelectorAll('title').length")).toBe(1);

    await pushPath("/todos");
    await waitFor(titleIs("Todos"));
    await pushPath("/");
    await waitFor(titleIs("fullstack-bun"));
    await view.evaluate("(history.back(), true)");
    await waitFor(titleIs("Todos"));
});
