// A big, deep space (scripts/seed.ts): the server keeps up, and the sidebar shows only the
// way to the open note, keeps it in view, and opens branches on demand.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { SessionUser } from "@numsgil/framework/server";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { seedSpace } from "../scripts/seed.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";

const COUNT = 300;
const CHAIN = 30;

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let user: TestUser;
let seeded: Awaited<ReturnType<typeof seedSpace>>;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    user = await signUp(server.url);
    const [owner] = await database.db<SessionUser[]>`select id, username, role from users`;
    if (!owner) throw new Error("No user");
    seeded = await seedSpace(database.db, owner, { count: COUNT, chain: CHAIN, depth: 6 });
    view = new Bun.WebView({ width: 1280, height: 800 });
    await logInView(view, server.url, user, "/");
}, 60_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 4000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) return;
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}; at ${await view.evaluate("location.pathname")}`);
}
const rows = () => view.evaluate(`document.querySelectorAll("#note-tree a").length`) as Promise<number>;

const deepest = () => seeded.notes[CHAIN - 1] ?? { id: "", title: "" };

async function json<T>(key: string, input: unknown): Promise<T> {
    return (await (await call(server.url, user, key, input)).json()) as T;
}

test("the server: the deepest note's parents in order, and no loop at any depth", async () => {
    const note = await json<{ ancestors: { title: string }[] }>("notes.get", { noteId: deepest().id });
    expect(note.ancestors.map((parent) => parent.title)).toEqual(
        Array.from({ length: CHAIN - 1 }, (_, i) => `Deep ${i + 1}`),
    );
    const top = seeded.notes[0];
    const response = await call(server.url, user, "notes.update", {
        noteId: top?.id,
        fields: {
            title: top?.title,
            body: "",
            parentId: deepest().id,
            tags: [],
            properties: [],
            visibility: "private",
            sharedWith: [],
        },
    });
    expect(response.status).toBe(400);
});

test("opening a deep note opens only the way to it, and shows it", async () => {
    await view.navigate(new URL(`/spaces/${seeded.spaceId}/notes/${deepest().id}`, server.url).href);
    await waitFor(`!!document.querySelector('#note-tree a[aria-current=page]')`);
    // The way down is open, nothing else.
    expect(await view.evaluate(`document.querySelectorAll('#note-tree [aria-expanded=true]').length`)).toBe(CHAIN - 1);
    const topLevel = seeded.notes.filter((note) => note.parentId === null).length;
    expect(await rows()).toBe(topLevel + CHAIN - 1);
    expect(await rows()).toBeLessThan(COUNT);
    // In the sidebar's view, without scrolling the page.
    await waitFor(`(() => {
        const side = document.querySelector("#app-sidebar").getBoundingClientRect();
        const row = document.querySelector("#note-tree a[aria-current=page]").getBoundingClientRect();
        return row.top >= side.top && row.bottom <= side.bottom;
    })()`);
    expect(await view.evaluate("scrollY")).toBe(0);
    // The breadcrumb: the first parent, "…", the last two.
    expect(await view.evaluate(`document.querySelector("#note-ancestors").textContent`)).toBe(
        `Deep 1…Deep ${CHAIN - 2}Deep ${CHAIN - 1}`,
    );
    await view.evaluate(`(document.querySelector("#note-ancestors-more").click(), true)`);
    await waitFor(`document.querySelectorAll("#note-ancestors a").length === ${CHAIN - 1}`);
});

test("branches open and close on demand", async () => {
    const before = await rows();
    const closed = `[...document.querySelectorAll('#note-tree [aria-expanded=false]')][0]`;
    // A bare button: none of the plain <button>'s hover sweep, which (as ::before) once
    // filled the whole sidebar from its top.
    expect(
        await view.evaluate(
            `getComputedStyle(${closed}, "::before").content + " " + getComputedStyle(${closed}).position`,
        ),
    ).toBe("none relative");
    const label = (await view.evaluate(`${closed}.getAttribute("aria-label")`)) as string;
    await view.evaluate(`(${closed}.click(), true)`);
    await waitFor(`document.querySelectorAll("#note-tree a").length > ${before}`);
    const toggle = `document.querySelector('#note-tree [aria-label=${JSON.stringify(label.replace("Expand", "Collapse"))}]')`;
    await waitFor(`${toggle}?.getAttribute("aria-expanded") === "true"`);
    await view.evaluate(`(${toggle}.click(), true)`);
    await waitFor(`document.querySelectorAll("#note-tree a").length === ${before}`);
    // Closing a branch on the way to the open note works too.
    await view.evaluate(`(document.querySelector('#note-tree [aria-label="Collapse Deep 1"]').click(), true)`);
    await waitFor(`document.querySelectorAll("#note-tree a").length === ${before - (CHAIN - 1)}`);
    // Opening a note unrolls its own branch, even one the reader closed: Deep 1 shows Deep 2.
    await view.evaluate(
        `([...document.querySelectorAll("#note-tree a")].find((a) => a.textContent === "Deep 1").click(), true)`,
    );
    await waitFor(
        `document.querySelector('#note-tree [aria-label="Collapse Deep 1"]')?.getAttribute("aria-expanded") === "true" && [...document.querySelectorAll("#note-tree a")].some((a) => a.textContent === "Deep 2")`,
    );
});

test("a big space shows its most used tags first, the rest on request", async () => {
    await waitFor(`document.querySelectorAll("#app-sidebar [aria-label=Tags] .tag").length === 12`);
    await view.evaluate(`(document.querySelector("#all-tags").click(), true)`);
    await waitFor(`document.querySelectorAll("#app-sidebar [aria-label=Tags] .tag").length > 12`);
});
