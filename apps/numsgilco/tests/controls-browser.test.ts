// A note's ```controls in the browser (app/routes/spaces/[spaceId]/_parts/live-note.ts): moving
// one recomputes the page, at most every 200 ms while it moves; the bar over the note lists
// what changed, resets it, and for editors saves it to the note.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let owner: TestUser;
let reader: TestUser;
let spaceId = "";
let noteId = "";

async function as<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (!response.ok) throw new Error(`${key}: ${response.status} ${await response.text()}`);
    return response.json() as Promise<T>;
}

const BODY = [
    "```controls",
    "property: Speed",
    "min: 0",
    "max: 100",
    "unit: km/h",
    "",
    "property: Angle",
    "kind: knob",
    "min: 0",
    "max: 90",
    "step: 5",
    "",
    "property: Lit",
    "kind: toggle",
    "",
    "property: Pace",
    "kind: select",
    "options: slow, steady, forced",
    "```",
    "",
    'Double `= Speed * 2`, angle `= Angle`, `= choice(Lit, "lit", "dark")`, pace `= upper(Pace)`.',
    "",
    "```meter",
    "value: Speed",
    "max: 100",
    "```",
    "",
    "```query",
    "list Level",
    "where Level <= this.Speed",
    "sort Level",
    "```",
].join("\n");

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    [owner, reader] = await Promise.all([signUp(server.url), signUp(server.url)]);
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Dials" })).id;
    await as(owner, "spaces.members.add", { spaceId, username: reader.username, role: "reader" });
    const fields = (title: string, body: string, properties: [string, string][]) => ({
        title,
        body,
        parentId: null,
        tags: [],
        properties: properties.map(([key, value]) => ({ key, value })),
        visibility: "members",
        sharedWith: [],
    });
    for (const [title, level] of [
        ["Low", "10"],
        ["Mid", "40"],
        ["High", "80"],
    ]) {
        await as(owner, "notes.create", { spaceId, fields: fields(title!, "", [["Level", level!]]) });
    }
    const properties: [string, string][] = [
        ["Speed", "30"],
        ["Angle", "45"],
        ["Lit", "true"],
        ["Pace", "steady"],
    ];
    noteId = (await as<{ id: string }>(owner, "notes.create", { spaceId, fields: fields("Dials", BODY, properties) }))
        .id;
    view = new Bun.WebView({ width: 1280, height: 900 });
}, 60_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) return;
        await Bun.sleep(25);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

const read = <T>(script: string) => view.evaluate(script) as Promise<T>;
const values = () => read<string[]>("[...document.querySelectorAll('#note-body .md-value')].map((v) => v.textContent)");
const recomputed = () => read<number>("Number(document.querySelector('#note-body').dataset.recomputed ?? 0)");
const listed = () => read<string>("document.querySelector('#note-body .md-query-list')?.textContent ?? ''");
const control = (property: string) => `#note-body [data-property=${property}]`;

/** Sets the slider as a drag does: input events, then change on release. */
const slide = (values: number[]) =>
    view.evaluate(`(() => {
        const input = document.querySelector("${control("Speed")} input");
        for (const value of ${JSON.stringify(values)}) {
            input.value = String(value);
            input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return true;
    })()`);
const release = () =>
    view.evaluate(
        `document.querySelector("${control("Speed")} input").dispatchEvent(new Event("change", { bubbles: true }))`,
    );

/** The rail's properties marked as set by a control and not saved: "Speed 50", one per line. */
const CHANGED = `[...document.querySelectorAll('#note-properties dd[data-changed]')].map((dd) => dd.previousElementSibling.textContent + " " + dd.textContent).join("\\n")`;

async function open(user: TestUser): Promise<void> {
    await logInView(view, server.url, user, `/spaces/${spaceId}/notes/${noteId}`);
    await waitFor(`!!document.querySelector("${control("Speed")} input:not([disabled])")`, 15_000);
    // Loaded the notes and drew the page once.
    await waitFor(`Number(document.querySelector('#note-body').dataset.recomputed ?? 0) >= 1`);
}

test("moving a control recomputes the page: values, meters, queries reading this", async () => {
    await open(owner);
    expect(await values()).toEqual(["60", "45", "lit", "STEADY"]);
    expect(await listed()).toBe("Low 10");

    await slide([50]);
    await release();
    await waitFor(`document.querySelector('#note-body .md-value')?.textContent === "100"`);
    expect(await listed()).toBe("Low 10Mid 40");
    expect(await read<string>(`document.querySelector("${control("Speed")} output").textContent`)).toBe("50 km/h");
    expect(await read<string>("document.querySelector('#note-body .meter__fill').style.width")).toBe("50%");
    // The rail shows the value set, marked; the bar offers Reset and Save.
    await waitFor(`${CHANGED} === "Speed 50"`);
    expect(await read<boolean>("!!document.querySelector('#controls-bar #controls-save')")).toBe(true);

    // The toggle, the select, the knob (dragged up, then stepped with the keyboard).
    await view.click(`${control("Lit")} button[role=switch]`);
    await waitFor(`document.querySelectorAll('#note-body .md-value')[2]?.textContent === "dark"`);
    await view.evaluate(`(() => {
        const select = document.querySelector("${control("Pace")} select");
        select.value = "forced";
        return select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(`document.querySelectorAll('#note-body .md-value')[3]?.textContent === "FORCED"`);
    const box = await read<{ x: number; y: number }>(
        `(() => { const r = document.querySelector("${control("Angle")} [role=slider]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
    );
    const mouse = (type: string, y: number) =>
        view.cdp("Input.dispatchMouseEvent", { type, x: box.x, y, button: "left", buttons: 1, clickCount: 1 });
    await mouse("mousePressed", box.y);
    // 160 px is the whole range (90): 16 px up is 9, on the 5 steps: 10.
    await mouse("mouseMoved", box.y - 16);
    await mouse("mouseReleased", box.y - 16);
    await waitFor(`document.querySelectorAll('#note-body .md-value')[1]?.textContent === "55"`);
    await view.press("ArrowUp");
    await waitFor(`document.querySelectorAll('#note-body .md-value')[1]?.textContent === "60"`);
    expect(
        await read<string>(`document.querySelector("${control("Angle")} [role=slider]").getAttribute("aria-valuenow")`),
    ).toBe("60");

    // Back to the stored value: that change is forgotten.
    await view.click(`${control("Lit")} button[role=switch]`);
    await waitFor(`!${CHANGED}.includes("Lit")`);
});

test("dragging recomputes at most every 200 ms, and once on release", async () => {
    const before = await recomputed();
    const started = Date.now();
    for (let i = 0; i < 12; i++) {
        await slide([20 + i]);
        await Bun.sleep(20);
    }
    const during = (await recomputed()) - before;
    const elapsed = Date.now() - started;
    // One right away, then one per 200 ms at most.
    expect(during).toBeLessThanOrEqual(Math.ceil(elapsed / 200) + 1);
    await release();
    await waitFor(`document.querySelector('#note-body .md-value')?.textContent === "62"`);
});

test("Reset forgets the values: the page shows the note as saved", async () => {
    await view.click("#controls-reset");
    await waitFor(`!document.querySelector('#controls-bar')`);
    await waitFor(`document.querySelector('#note-body .md-value')?.textContent === "60"`);
    expect(await values()).toEqual(["60", "45", "lit", "STEADY"]);
    expect(await read<string>(`document.querySelector("${control("Speed")} input").value`)).toBe("30");
});

test("an editor saves: one new version of this note, with what the controls set", async () => {
    const before = await as<{ version: number }>(owner, "notes.get", { noteId });
    await slide([70]);
    await release();
    await view.click(`${control("Lit")} button[role=switch]`);
    await waitFor(`${CHANGED}.includes("Lit false")`);
    await view.click("#controls-save");
    await waitFor(`!document.querySelector('#controls-bar')`);
    const after = await as<{ version: number; properties: { key: string; value: string }[] }>(owner, "notes.get", {
        noteId,
    });
    expect(after.version).toBe(before.version + 1);
    expect(after.properties).toEqual([
        { key: "Speed", value: "70" },
        { key: "Angle", value: "45" },
        { key: "Lit", value: "false" },
        { key: "Pace", value: "steady" },
    ]);
    // The page shows the saved note, nothing marked as changed.
    await waitFor(`document.querySelector('#note-body .md-value')?.textContent === "140"`);
    expect(await read<boolean>("!!document.querySelector('#note-properties dd[data-changed]')")).toBe(false);
}, 30_000);

// Last: logging the tab in as the reader logs the owner's session out.
test("a reader tries values but cannot save them", async () => {
    await open(reader);
    await slide([90]);
    await release();
    await waitFor(`document.querySelector('#note-body .md-value')?.textContent === "180"`);
    expect(await read<string>("document.querySelector('#controls-bar').textContent")).toContain(
        "Only editors can save",
    );
    expect(await read<boolean>("!!document.querySelector('#controls-save')")).toBe(false);
}, 30_000);
