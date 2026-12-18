// The chat's pages in a browser, against a fake provider: a new chat streams its reply in, Enter
// sends, regenerate adds a version with ‹ n/m ›, stop keeps the text, typing anywhere goes into the
// box, a tool waits for Allow, an
// inactive model is asked for only at the send, and the sidebar groups chats by project.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { createSecrets } from "@/server/chat/secrets.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";
import { startFakeProvider, type FakeProvider } from "./fake-provider.ts";

// Replies stream in over a few seconds; waitFor's own limit should be the one that reports.
setDefaultTimeout(20_000);

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let provider: FakeProvider;
let view: Bun.WebView;
let owner: TestUser;
let modelId: string;
let projectId: string;

async function ok<T>(key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, owner, key, input);
    if (response.status !== 200) throw new Error(`${key} answered ${response.status}: ${await response.text()}`);
    return (await response.json()) as T;
}

beforeAll(async () => {
    database = await createTestDatabase();
    provider = startFakeProvider();
    server = startServer({
        port: 0,
        db: database.db,
        discord: fakeDiscord.login,
        chat: { secrets: createSecrets("a test secret, long enough"), checkHost: async () => {} },
    });
    owner = await signUp(server.url);
    const added = await ok<{ id: string }>("chat.providers.add", {
        preset: null,
        name: "Fake",
        baseUrl: provider.url,
        key: provider.key,
    });
    modelId = (await ok<{ id: string }>("chat.models.add", { providerId: added.id, model: "fake/model-a" })).id;
    projectId = (await ok<{ id: string }>("chat.projects.add", { name: "Tavern" })).id;
    await ok("chat.projects.update", { id: projectId, modelId, systemPrompt: "You are Oriane." });
    view = new Bun.WebView({ width: 1280, height: 900 });
    await logInView(view, server.url, owner, "/chat/settings");
}, 30_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await provider.stop();
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) return;
        await Bun.sleep(50);
    }
    const page = await view.evaluate("location.pathname");
    const text = await view.evaluate("document.querySelector('main')?.textContent?.slice(0, 400)");
    throw new Error(`Timed out waiting for: ${script}; at ${page}, showing: ${text}`);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const count = (selector: string) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
const click = (selector: string) => view.evaluate(`(${q(selector)}.click(), true)`);
const lastReply = `[...document.querySelectorAll('[data-role=assistant]')].at(-1)`;

/** Types into the message box, then presses Enter (a desktop: it sends). */
async function say(text: string) {
    await view.click("#composer-text");
    await view.type(text);
    await view.press("Enter");
}

test("a new chat streams its reply in, and the sidebar lists it under its project", async () => {
    await view.navigate(new URL(`/chat/new/${projectId}`, server.url).href);
    await waitFor(`${q("#new-chat-model")}?.value === ${JSON.stringify(modelId)}`);
    provider.scripts.push({ reasoning: ["Pondering"], content: ["Well ", "met, ", "traveller."], delayMs: 120 });
    await say("Hello there");

    await waitFor(`/^\\/chat\\/[0-9A-Z]{26}$/.test(location.pathname)`);
    // Streams in as plain text, then shows the server's HTML.
    await waitFor(`${lastReply}?.textContent.includes('Well met')`);
    await waitFor(`${lastReply}?.dataset.status === 'done' && !!${lastReply}.querySelector('p')`);
    expect(await view.evaluate(`${lastReply}.textContent.includes('traveller.')`)).toBe(true);
    // Its reasoning folded once the answer came.
    expect(await view.evaluate(`${lastReply}.querySelector('[data-reasoning]').open`)).toBe(false);
    expect(await view.evaluate(`${q("[data-role=user]")}.textContent.includes('Hello there')`)).toBe(true);
    expect(await view.evaluate(`${q("#scope-name")}.textContent`)).toBe("Chat");
    await waitFor(
        `${q(`[data-project="${projectId}"]`)}?.open && ${q(`[data-project="${projectId}"]`)}.textContent.includes('Hello there')`,
    );
});

test("a picked title model stays shown once the settings refetch", async () => {
    const chatPage = String(await view.evaluate("location.href"));
    await view.navigate(new URL("/chat/settings", server.url).href);
    await waitFor(`${q("#title-model")}?.value === ''`);
    await view.evaluate(
        `(() => { const s = ${q("#title-model")}; s.value = ${JSON.stringify(modelId)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`,
    );
    const saved = async () =>
        (await ok<{ settings: { titleModelId: string | null } }>("chat.setup")).settings.titleModelId;
    for (let tries = 0; (await saved()) !== modelId; tries++) {
        if (tries > 100) throw new Error("The title model was never saved");
        await Bun.sleep(20);
    }
    // The page's own setup refetched (its options rebuilt): the choice must still show.
    await Bun.sleep(500);
    expect(await view.evaluate(`${q("#title-model")}.value`)).toBe(modelId);
    await ok("chat.updateSettings", { titleModelId: null });
    await waitFor(`${q("#title-model")}.value === ''`);
    await view.navigate(chatPage);
    await waitFor(`${lastReply}?.dataset.status === 'done'`);
});

test("regenerate adds a version beside the reply; the arrows go between them", async () => {
    provider.scripts.push({ content: ["Second take."] });
    await view.evaluate(`(${lastReply}.querySelector('[aria-label=Regenerate]').click(), true)`);
    await waitFor(`${lastReply}?.textContent.includes('Second take.') && ${lastReply}.dataset.status === 'done'`);
    expect(await view.evaluate(`${lastReply}.querySelector('[data-siblings]').textContent`)).toContain("2/2");
    await view.evaluate(`(${lastReply}.querySelector('[aria-label="Previous version"]').click(), true)`);
    await waitFor(`${lastReply}?.textContent.includes('traveller.')`);
    expect(await view.evaluate(`${lastReply}.querySelector('[data-siblings]').textContent`)).toContain("1/2");
});

test("Stop ends a reply and keeps its text", async () => {
    provider.scripts.push({ content: ["one ", "two ", "three ", "four ", "five ", "six"], delayMs: 400 });
    await say("Count slowly");
    await waitFor(`!!${q("#composer-stop")}`);
    await waitFor(`${lastReply}?.textContent.includes('one')`);
    await click("#composer-stop");
    await waitFor(`${lastReply}?.dataset.status === 'stopped'`);
    expect(await view.evaluate(`${lastReply}.textContent.includes('six')`)).toBe(false);
    await waitFor(`!!${q("#composer-send")}`);
});

/**
 * Real keystrokes, through CDP: keydown, then the character goes to what has focus then.
 * (`view.type` inserts text with no keydown, like a paste, into the last focused field.)
 */
async function keystrokes(text: string) {
    for (const key of text) {
        await view.cdp("Input.dispatchKeyEvent", { type: "keyDown", key, text: key });
        await view.cdp("Input.dispatchKeyEvent", { type: "keyUp", key });
    }
}

test("typing anywhere on a chat goes into the box, first character included; a space does not", async () => {
    const box = q("#composer-text");
    const focused = `document.activeElement === ${box}`;
    await view.evaluate(`(document.activeElement?.blur(), ${box}.value = "", true)`);
    await keystrokes(" ");
    expect(await view.evaluate(`${focused} || ${box}.value !== ""`)).toBe(false);
    await keystrokes("Hi there");
    await waitFor(`${focused} && ${box}.value === "Hi there"`);
    // Typed again after leaving it: after the draft, wherever its cursor was.
    await view.evaluate(`(${box}.setSelectionRange(0, 0), ${box}.blur(), true)`);
    await keystrokes("!");
    await waitFor(`${focused} && ${box}.value === "Hi there!"`);

    // An open dialog keeps its keys.
    await view.evaluate(`(${box}.blur(), true)`);
    await view.evaluate(
        `(() => { const d = document.createElement("dialog"); d.id = "probe-dialog"; document.body.append(d); d.showModal(); return true; })()`,
    );
    await keystrokes("x");
    await Bun.sleep(100);
    expect(await view.evaluate(`${focused} || ${box}.value !== "Hi there!"`)).toBe(false);
    await view.evaluate(
        `(${q("#probe-dialog")}.remove(), ${box}.value = "", ${box}.dispatchEvent(new Event("input", { bubbles: true })), true)`,
    );
});

test("a tool set to ask waits for Allow, then the turn goes on", async () => {
    await ok("chat.models.update", { id: modelId, tools: true });
    await ok("chat.projects.update", { id: projectId, tools: { list_directory: "ask" } });
    provider.scripts.push(
        { calls: [{ name: "list_directory", arguments: '{"path":"/"}' }] },
        { content: ["You have no spaces yet."] },
    );
    await say("What do I have?");
    await waitFor(`${lastReply}?.dataset.status === 'awaiting_approval'`);
    await waitFor(`!!${lastReply}.querySelector('[data-approval=pending] button')`);
    await view.evaluate(`(${lastReply}.querySelector('[data-approval=pending] button').click(), true)`);
    await waitFor(
        `${lastReply}?.dataset.status === 'done' && ${lastReply}.textContent.includes('You have no spaces yet.')`,
    );
    expect(await view.evaluate(`${lastReply}.querySelector('[data-call]').dataset.approval`)).toBe("allowed");
    await ok("chat.projects.update", { id: projectId, tools: {} });
});

test("an old chat on an inactive model opens quietly; the picker comes at the send", async () => {
    const other = await ok<{ id: string }>("chat.models.add", {
        providerId: (await ok<{ providers: { id: string }[] }>("chat.setup")).providers[0]?.id,
        model: "fake/model-b",
    });
    await ok("chat.models.remove", { id: modelId });
    await view.evaluate("location.reload(), true");
    await waitFor(`!!${q("#chat-model-inactive")}`);
    // Reading: no dialog.
    expect(await view.evaluate(`!!document.querySelector('dialog:modal')`)).toBe(false);

    await say("Still there?");
    await waitFor(`${q("#pick-model")}?.matches(':modal')`);
    await click(`#pick-model [data-model="${other.id}"]`);
    await waitFor(`${lastReply}?.textContent.includes('Echo: Still there?') && ${lastReply}.dataset.status === 'done'`);
    expect(provider.requests.at(-1)?.model).toBe("fake/model-b");
    await waitFor(`!${q("#chat-model-inactive")}`);
    expect(await view.evaluate(`${count("#messages [data-message]")}`)).toBeGreaterThan(4);
});

test("a reply that reached its token limit says so; one whose connection broke shows why", async () => {
    provider.scripts.push({ content: ["Once upon a"], finish: "length" });
    await say("Tell a long story");
    await waitFor(`${lastReply}?.dataset.status === 'done' && !!${lastReply}.querySelector('[data-cut=length]')`);
    provider.scripts.push({ content: ["Well, I"], finish: "sensitive" });
    await say("Something spicy");
    await waitFor(
        `${lastReply}?.querySelector('[data-cut=sensitive]')?.textContent === "Stopped by the provider's content filter."`,
    );
    provider.scripts.push({ content: ["Half of it"], cut: true });
    await say("Again");
    await waitFor(
        `${lastReply}?.dataset.status === 'error' && ${lastReply}.textContent.includes('The connection ended before the reply finished') && ${lastReply}.textContent.includes('Half of it')`,
    );
});

test("on a phone, the title has its own line and a long code line scrolls in its block", async () => {
    provider.scripts.push({
        content: ["# Big\n\n### Small\n\nHere:\n\n```python\n" + `print("${"x".repeat(300)}")` + "\n```\n"],
    });
    await say("Code please");
    await waitFor(`${lastReply}?.dataset.status === 'done' && !!${lastReply}.querySelector('pre')`);
    // A note's styles, at the chat's size (md, 15 px), not a note's.
    expect(await view.evaluate(`getComputedStyle(${lastReply}.querySelector('pre').parentElement).fontSize`)).toBe(
        "15px",
    );
    // Headings a step or two below a note's (xl and lg: 22 and 17 px).
    expect(
        await view.evaluate(
            `['h1', 'h3'].map((h) => getComputedStyle(${lastReply}.querySelector(h)).fontSize).join(' ')`,
        ),
    ).toBe("22px 17px");
    await view.resize(400, 800);
    try {
        await waitFor(`(() => {
            const title = ${q("#chat-title")}.getBoundingClientRect();
            const model = ${q("#chat-model")}.getBoundingClientRect();
            return model.top >= title.bottom && document.documentElement.scrollWidth <= innerWidth;
        })()`);
    } finally {
        await view.resize(1280, 900);
    }
});

test("a project's note is picked from a searchable list, and unpicked from it", async () => {
    const chatPage = String(await view.evaluate("location.href"));
    const space = await ok<{ id: string }>("spaces.create", { name: "Prompts" });
    for (const title of ["Oriane", "Selene", "Tavern rules"]) {
        await ok("notes.create", {
            spaceId: space.id,
            fields: {
                title,
                body: `${title}'s prompt.`,
                parentId: null,
                tags: [],
                properties: [],
                visibility: "private",
                sharedWith: [],
            },
        });
    }
    await view.navigate(new URL(`/chat/projects/${projectId}`, server.url).href);
    await view.click("#project-note");
    await waitFor(`document.activeElement?.id === 'project-note-search'`);
    // Recent notes before anything is typed, after the "no note" row.
    await waitFor(`${count("#project-note-options [role=option]")} >= 4`);
    await view.type("seLE");
    await waitFor(
        `${count("#project-note-options [role=option]")} === 1 && ${q("#project-note-options [role=option]")}.textContent.startsWith('Selene')`,
    );
    await view.press("Enter");
    const linked = async () => (await ok<{ noteId: string | null }>("chat.projects.get", { id: projectId })).noteId;
    for (let tries = 0; (await linked()) === null; tries++) {
        if (tries > 100) throw new Error("The note was never linked");
        await Bun.sleep(20);
    }
    await waitFor(`${q("#project-note")}.textContent.includes('Selene')`);

    await view.click("#project-note");
    await waitFor(`!!${q('#project-note-options [data-key=""]')}`);
    await view.click('#project-note-options [data-key=""]');
    await waitFor(`${q("#project-note")}.textContent.includes('No note')`);
    expect(await linked()).toBeNull();
    await view.navigate(chatPage);
    await waitFor(`${lastReply}?.dataset.status === 'done'`);
});

test("the sidebar's + makes a project and opens its settings; a project's name opens them too", async () => {
    const chatPage = String(await view.evaluate("location.href"));
    await click("#sidebar-new-project");
    await waitFor(`${q("#project-dialog")}?.matches(':modal')`);
    await view.evaluate(
        `(() => { const i = ${q("#project-new")}; i.value = "Library"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`,
    );
    await click("#project-create");
    await waitFor(
        `location.pathname.startsWith('/chat/projects/') && document.title === 'Library · Chat · numsgil.co'`,
    );
    const created = String(await view.evaluate("location.pathname.split('/').pop()"));
    await waitFor(`!!${q(`[data-project="${created}"]`)}`);

    // From a chat, its project's name (a native click, in its group's head) goes to its settings.
    await view.navigate(chatPage);
    await waitFor(`${lastReply}?.dataset.status === 'done'`);
    // The box sits at the screen's bottom and the head under the app's bar, at either end of the chat.
    const pinned = `(() => {
        const box = ${q("#composer")}.getBoundingClientRect();
        const top = ${q("#chat-top")}.getBoundingClientRect();
        const bar = document.querySelector("header").getBoundingClientRect();
        return Math.abs(box.bottom - innerHeight) <= 32 && Math.abs(top.top - bar.bottom) <= 1;
    })()`;
    await view.evaluate(`(document.querySelector("#messages").style.paddingBottom = "3000px", true)`);
    await view.evaluate("(scrollTo(0, 0), true)");
    await waitFor(pinned);
    await view.evaluate("(scrollTo(0, document.documentElement.scrollHeight / 2), true)");
    await waitFor(pinned);
    await view.evaluate(`(document.querySelector("#messages").style.paddingBottom = "", true)`);
    // The chevron folds the group and stays on the page.
    const group = q(`[data-project="${projectId}"]`);
    await waitFor(`${group}.open`);
    await view.click(`[data-project="${projectId}"] summary > span`);
    await waitFor(`!${group}.open && location.href === ${JSON.stringify(chatPage)}`);
    await view.click(`[data-project="${projectId}"] summary > span`);
    await waitFor(`${group}.open`);
    await view.click(`[data-project="${projectId}"] summary a[href="/chat/projects/${projectId}"]`);
    await waitFor(`location.pathname === '/chat/projects/${projectId}'`);
});
