// numsgil.co's production build in a real browser: built into a temporary folder and run
// as the droplet runs it. Every other test (and the dev server) compiles Solid with hot
// refresh, which wraps each component, so code that only misbehaves without it is caught
// here alone: the editor once refetched its note forever in the build and nowhere else.
//
// Each page must render (its title is set from its data) and then settle: no "Loading…",
// and no WebSocket message for a while. The build talks to the real Discord, so the test
// logs in by writing a session into the database.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "@numsgil/framework/build";
import { createSession, createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import { ulid } from "@/server/ulid.ts";
import { expectInstallable } from "./manifest.ts";
import { smallCodex } from "./rules-codex.ts";

let database: TestDatabase;
let outdir: string;
let server: Bun.Subprocess;
let base: string;
let port: number;
let cookie: string;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    await importRules(database.db, buildRows(smallCodex()).rows);
    outdir = await mkdtemp(join(tmpdir(), "numsgilco-prod-"));
    await buildApp({ outdir, log: false });
    port = 4100 + Math.floor(Math.random() * 800);
    // Not localhost: WebViews of one test process share cookies by host (ports aside), and the
    // other files' logins there would replace this session's cookie.
    base = `http://127.0.0.1:${port}`;
    await startBuilt();
    const [user] = await database.db<{ id: number }[]>`
        insert into users (username, role) values ('production-test', 'admin') returning id`;
    const { token } = await createSession(database.db, user!.id);
    cookie = `session=${token}`;
    view = new Bun.WebView({ width: 1280, height: 800 });
    await view.navigate(`${base}/`);
    await view.evaluate(`(document.cookie = ${JSON.stringify(`${cookie}; path=/`)}, true)`);
}, 120_000);

afterAll(async () => {
    view?.close();
    server?.kill();
    await server?.exited;
    await rm(outdir, { recursive: true, force: true });
    await database?.drop();
});

/** Runs the build's server and waits until it answers. */
async function startBuilt(): Promise<void> {
    // From inside the build folder, like the service: the asset manifest is cwd-relative.
    server = Bun.spawn(["bun", "server.js"], {
        cwd: outdir,
        env: {
            ...process.env,
            PORT: String(port),
            NODE_ENV: "production",
            DATABASE_URL: database.url,
            // Never used: the test does not log in through Discord.
            DISCORD_CLIENT_ID: "production-test",
            DISCORD_CLIENT_SECRET: "production-test",
            // No uploads: the app's .env would otherwise point the build at the real bucket.
            S3_BUCKET: "",
        },
        stdout: "ignore",
        stderr: "inherit",
    });
    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            await fetch(`${base}/api/health`);
            return;
        } catch {
            await Bun.sleep(50);
        }
    }
}

/** Calls a procedure over HTTP as the test's user. */
async function call<T>(key: string, input: unknown): Promise<T> {
    const response = await fetch(`${base}/api/${key.replaceAll(".", "/")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(input),
    });
    if (!response.ok) {
        throw new Error(`${key}: ${response.status} ${await response.text()}`);
    }
    return (await response.json()) as T;
}

/** Waits until `script` is true in the page, or fails naming `what`. */
async function waitUntil(script: string, what: string, timeoutMs = 8000): Promise<void> {
    const started = Date.now();
    while (!(await view.evaluate(script))) {
        if (Date.now() - started > timeoutMs) {
            const toasts = await view.evaluate(
                `[...document.querySelectorAll("#toaster li")].map((li) => li.textContent).join(" | ")`,
            );
            throw new Error(`Timed out waiting for ${what} (toasts: ${toasts || "none"})`);
        }
        await Bun.sleep(50);
    }
}

/** Rendered: pages set their title from their data. */
const titled = (title: string) => `document.title === ${JSON.stringify(title)}`;

/**
 * Opens `path`, waits until `ready` (a script) is true, then checks that the page goes
 * quiet: after a second for what is still finishing (the next page of a list), another
 * second without a WebSocket message. A refetch loop sends dozens a second.
 */
async function expectSettles(path: string, ready: string): Promise<void> {
    await view.navigate(`${base}${path}`);
    const started = Date.now();
    while (!(await view.evaluate(ready))) {
        if (Date.now() - started > 8000) {
            const shown = await view.evaluate("document.title + ' | ' + document.body.innerText.slice(0, 200)");
            throw new Error(`${path} never got to ${ready}; it shows: ${shown}`);
        }
        await Bun.sleep(50);
    }
    await view.evaluate(`(() => {
        window.__sends = 0;
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (...args) { window.__sends++; return send.apply(this, args); };
        return true;
    })()`);
    await Bun.sleep(1000);
    await view.evaluate("(window.__sends = 0, true)");
    await Bun.sleep(1000);
    const after = JSON.parse(
        (await view.evaluate(
            `JSON.stringify({ sends: window.__sends, loading: document.body.innerText.includes("Loading…") })`,
        )) as string,
    ) as { sends: number; loading: boolean };
    // The path in the comparison, so a failure names the page.
    expect({ path, ...after }).toEqual({ path, sends: 0, loading: false });
}

test("the manifest's icons are served from the build", async () => {
    await expectInstallable(base);
});

test("the notes pages render and settle", async () => {
    const space = await call<{ id: string }>("spaces.create", { name: "Built", starter: true });
    const tree = await call<{ id: string; title: string }[]>("notes.tree", { spaceId: space.id });
    const note = tree.find((entry) => entry.title === "Start here");
    expect(note).toBeDefined();
    const noteId = note?.id ?? "";

    const editor = `document.querySelector(".cm-content") !== null`;
    const pages: [string, string][] = [
        ["/", titled("numsgil.co")],
        [`/spaces/${space.id}`, titled("Built · numsgil.co")],
        [`/spaces/${space.id}/notes/${noteId}`, titled("Start here · numsgil.co")],
        [`/spaces/${space.id}/edit/${noteId}`, `${titled("Editing Start here · numsgil.co")} && ${editor}`],
        [`/spaces/${space.id}/edit/new`, editor],
        [`/spaces/${space.id}/history/${noteId}`, titled("History of Start here · numsgil.co")],
        [`/spaces/${space.id}/members`, titled("Members · Built · numsgil.co")],
        // By content: this page's title and the new note's lose to the space's (TODO.md).
        [`/spaces/${space.id}/trash`, `document.querySelector("#trash-empty") !== null`],
    ];
    for (const [path, ready] of pages) {
        await expectSettles(path, ready);
    }
}, 60_000);

test("the service worker takes the page, and keeps the app's files (not its data)", async () => {
    await view.navigate(`${base}/pathfinder/feats`);
    await waitUntil("navigator.serviceWorker.controller !== null", "the service worker to control the page");
    // A reload goes through it: the HTML kept, the built files it loaded kept.
    await view.navigate(`${base}/pathfinder/spells`);
    await waitUntil(titled("Spells · numsgil.co"), "the spells page");
    const kept = JSON.parse(
        (await view.evaluate(`(async () => {
            const shell = await (await caches.open("shell")).keys();
            const assets = await (await caches.open("assets")).keys();
            return JSON.stringify({ shell: shell.map((r) => new URL(r.url).pathname), assets: assets.map((r) => r.url) });
        })()`)) as string,
    ) as { shell: string[]; assets: string[] };
    expect(kept.shell).toEqual(["/"]);
    expect(kept.assets.length).toBeGreaterThan(0);
    expect(kept.assets.every((url) => /^\/[^/]+-[a-z0-9]{8}\.[a-z0-9]+$/.test(new URL(url).pathname))).toBe(true);
}, 30_000);

test("the Pathfinder pages render and settle", async () => {
    const spell = await call<{ name: string }>("rules.spells.get", { id: "spell:gate" });
    const feat = await call<{ name: string }>("rules.feats.get", { id: "feat:weapon-focus" });
    const character = await call<{ id: string }>("characters.create", {
        name: "Built wizard",
        classId: "class:wizard",
        level: 5,
        prepared: true,
    });

    // An entry by its open dialog: over a list, which page's title wins is a race (TODO.md).
    const entry = (id: string, name: string) =>
        `document.querySelector("dialog#${id}[open] #${id}-title")?.textContent === ${JSON.stringify(name)}`;
    const pages: [string, string][] = [
        ["/pathfinder/spells", titled("Spells · numsgil.co")],
        ["/pathfinder/spells/spell:gate", entry("spell", spell.name)],
        ["/pathfinder/feats", titled("Feats · numsgil.co")],
        ["/pathfinder/feats/feat:weapon-focus", entry("feat", feat.name)],
        ["/pathfinder/characters", titled("Spellbooks · numsgil.co")],
        [`/pathfinder/characters/${character.id}`, titled("Built wizard · numsgil.co")],
        [`/pathfinder/characters/${character.id}?tab=book`, titled("Built wizard · numsgil.co")],
        [`/pathfinder/characters/${character.id}/spells/spell:gate`, entry("spell", spell.name)],
    ];
    for (const [path, ready] of pages) {
        await expectSettles(path, ready);
    }
}, 60_000);

test("the chat pages render and settle", async () => {
    // Written directly: the built server only reaches public providers, and nothing is sent here.
    const db = database.db;
    const [user] = await db<{ id: number }[]>`select id from users where username = 'production-test'`;
    const userId = user?.id ?? 0;
    const [providerId, modelId, projectId, chatId, messageId, replyId] = [0, 1, 2, 3, 4, 5].map(() => ulid());
    await db`insert into chat_providers (id, user_id, name, base_url, key_cipher, key_hint)
        values (${providerId}, ${userId}, 'Built provider', 'https://api.example.com/v1', ${new Uint8Array(40)}, 'abcd')`;
    await db`insert into chat_models (id, user_id, provider_id, model, name)
        values (${modelId}, ${userId}, ${providerId}, 'built/model', 'Built model')`;
    await db`insert into chat_projects (id, user_id, name, system_prompt, model_id)
        values (${projectId}, ${userId}, 'Built project', 'You are built.', ${modelId})`;
    await db`insert into chats (id, user_id, project_id, model_id, title, current_leaf)
        values (${chatId}, ${userId}, ${projectId}, ${modelId}, 'Built chat', ${replyId})`;
    await db`insert into chat_messages (id, chat_id, parent_id, role, content)
        values (${messageId}, ${chatId}, null, 'user', 'Hello')`;
    await db`insert into chat_messages (id, chat_id, parent_id, role, content, steps, model_id)
        values (${replyId}, ${chatId}, ${messageId}, 'assistant', 'Hi *there*.',
            ${JSON.stringify([{ reasoning: "Hm.", content: "Hi *there*.", calls: [] }])}::text::jsonb, ${modelId})`;

    const pages: [string, string][] = [
        ["/chat", titled("Chat · numsgil.co")],
        ["/chat/settings", titled("Providers and models · numsgil.co")],
        [`/chat/projects/${projectId}`, titled("Built project · Chat · numsgil.co")],
        [`/chat/new/${projectId}`, titled("New chat · Built project · numsgil.co")],
        [
            `/chat/${chatId}`,
            `${titled("Built chat · numsgil.co")} && document.querySelector("[data-role=assistant] em") !== null`,
        ],
    ];
    for (const [path, ready] of pages) {
        await expectSettles(path, ready);
    }
}, 60_000);

// Last: it stops the server and starts it again.
test("with the server gone, the app opens from what the service worker kept, says so, and comes back", async () => {
    await view.navigate(`${base}/pathfinder/feats`);
    await waitUntil("navigator.serviceWorker.controller !== null", "the service worker to control the page");
    server.kill();
    await server.exited;
    expect(await fetch(`${base}/`).catch(() => "refused")).toBe("refused");
    // An address not opened before: the kept HTML, and the app's frame drawn by the kept code.
    await view.navigate(`${base}/pathfinder/characters?offline`);
    await waitUntil(`document.querySelector("header #theme-toggle") !== null`, "the app's frame without a server");
    // No bucket here, so no CDN to ask, and the browser is online.
    const toasts = `[...document.querySelectorAll("#toaster li")].map((li) => li.textContent).join("|")`;
    await waitUntil(`(${toasts}).includes("numsgil.co can't be reached")`, "the toast naming the cause", 12_000);
    // As if this page were from before a deploy: its entry script is not the one the server names.
    await view.evaluate(
        `(document.querySelector("script[type=module][src]").setAttribute("src", "/old-entry.js"), true)`,
    );
    await startBuilt();
    await waitUntil(
        `(${toasts}) === "Connected again.|A new version of numsgil.co is ready.Reload"`,
        "the toasts saying it is back, with a new version",
        12_000,
    );
}, 45_000);
