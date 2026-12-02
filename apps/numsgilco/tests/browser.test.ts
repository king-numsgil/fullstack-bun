// The app in a browser: a space, notes linking to each other, math, and a reader's view.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, logInView, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let owner: TestUser;
let reader: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    [owner, reader] = [await signUp(server.url), await signUp(server.url)];
    view = new Bun.WebView();
    await logInView(view, server.url, owner, "/");
}, 30_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

/** Shorter than a test's own timeout, so a failure says what the page showed then. */
async function waitFor(script: string, timeoutMs = 4000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    const page = await view.evaluate(
        "location.pathname + location.search + ': ' + (document.querySelector('main')?.textContent ?? '').slice(0, 300)",
    );
    throw new Error(`Timed out waiting for: ${script}; at ${page}`);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const click = (selector: string) => view.evaluate(`(${q(selector)}.click(), true)`);
/** Types into an input or textarea the way a person would, so its onInput runs. */
const type = (selector: string, value: string) =>
    view.evaluate(
        `(() => { const el = ${q(selector)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new InputEvent("input", { bubbles: true })); return true; })()`,
    );
/** Clicks the first element matching `selector` whose text is `text`. */
const clickText = (selector: string, text: string) =>
    view.evaluate(
        `([...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.trim() === ${JSON.stringify(text)}).click(), true)`,
    );

let spaceId = "";

test("start a space, write a note with math and a link to a note to come", async () => {
    await waitFor(`!!${q("#space-new")}`);
    await type("#space-new", "Physics");
    await click("#space-create");
    await waitFor("/^\\/spaces\\/[0-9A-Z]{26}$/.test(location.pathname)");
    spaceId = String(await view.evaluate("location.pathname.split('/')[2]"));
    await waitFor(`${q("#space-name")}?.textContent === "Physics" && !!${q("#space-empty")}`);

    await clickText("a", "New note");
    await waitFor(`!!${q("#note-editor")}`);
    await type("#note-title-input", "Schrödinger");
    await type("#note-tags", "quantum, #waves, Quantum");
    await type("#note-body-input", "Evolves by $i\\hbar\\,\\partial_t\\psi = \\hat H\\psi$, see [[Hamiltonian]].");
    // The preview is the server's rendering, links and math included.
    await waitFor(
        `!!${q("#note-preview math")} && ${q("#note-preview a.wikilink.missing")}?.textContent === "Hamiltonian"`,
    );
    await click("#note-save");

    await waitFor(`${q("#note-title")}?.textContent === "Schrödinger"`);
    expect(await view.evaluate(`[...document.querySelectorAll("#note .tag")].map((el) => el.textContent).join()`)).toBe(
        "quantum,waves,Private",
    );
    expect(await view.evaluate(`${q("#note-body math")}?.textContent.includes("ℏ")`)).toBe(true);
    // The sidebar's tree is live.
    await waitFor(`${q("#note-tree")}?.textContent.includes("Schrödinger")`);
});

test("the math font loads, from the app's own @font-face", async () => {
    await waitFor(
        `[...document.fonts].some((font) => font.family.replaceAll('"', "") === "Noto Sans Math" && font.status === "loaded")`,
    );
    expect(await view.evaluate(`getComputedStyle(${q("#note-body math")}).fontFamily`)).toContain("Noto Sans Math");
});

test("following a link to a missing note creates it, and the first note's link comes alive", async () => {
    const first = (await view.evaluate("location.pathname")) as string;
    await click("#note-body a.wikilink.missing");
    await waitFor(
        `location.pathname === "/spaces/${spaceId}/new" && ${q("#note-title-input")}?.value === "Hamiltonian"`,
    );
    await type("#note-body-input", "The energy: $$\\hat H = -\\frac{\\hbar^2}{2m}\\nabla^2 + V$$");
    await click("#note-save");
    await waitFor(`${q("#note-title")}?.textContent === "Hamiltonian"`);
    // Backlinks: the note that mentions it.
    await waitFor(`${q("#note-backlinks")}?.textContent.includes("Schrödinger")`);

    // In-app links open in place: the page is not reloaded.
    await view.evaluate("(window.__stayed = true)");
    await clickText("#note-backlinks a", "Schrödinger");
    await waitFor(`location.pathname === ${JSON.stringify(first)} && !!${q("#note-body a.wikilink:not(.missing)")}`);
    expect(await view.evaluate("window.__stayed === true")).toBe(true);
});

test("raw HTML in a note stays text in the page", async () => {
    await clickText("#note a", "Edit");
    await waitFor(`!!${q("#note-editor")}`);
    await type("#note-body-input", `<img src=x onerror="window.__pwned = true"> and [[Hamiltonian]]`);
    await click("#note-save");
    await waitFor(`${q("#note-body")}?.textContent.includes("<img src=x")`);
    expect(await view.evaluate("window.__pwned === undefined && !document.querySelector('#note-body img')")).toBe(true);
});

test("the owner renames the space from the pencil next to its name", async () => {
    await clickText("#app-sidebar a", "Physics");
    await waitFor(`location.pathname === "/spaces/${spaceId}" && !!${q("#space-home")}`);
    await click("#space-rename");
    await waitFor(`${q("#space-rename-dialog")}.open && ${q("#space-rename-input")}.value === "Physics"`);
    await type("#space-rename-input", "Physics research");
    await click("#space-rename-save");
    // The dialog closes; the header, the sidebar and the tab title follow.
    await waitFor(
        `!${q("#space-rename-dialog")}.open && ${q("#space-name")}.textContent === "Physics research" && [...document.querySelectorAll("#app-sidebar a")].some((a) => a.textContent === "Physics research") && document.title.startsWith("Physics research")`,
    );
    // An empty name is refused, and the dialog stays open with the error.
    await click("#space-rename");
    await type("#space-rename-input", "   ");
    await view.evaluate(`(${q("#space-rename-dialog form")}.requestSubmit(), true)`);
    await waitFor(`${q("#space-rename-dialog")}.open && !!${q("#space-rename-dialog [role=alert]")}`);
    await view.evaluate(`(${q("#space-rename-dialog")}.close(), true)`);
});

test("the front page: a description, the notes as cards, and pinned notes", async () => {
    await waitFor(`!!${q("#space-describe")}`);
    // Both notes are at the top of the space.
    expect(await view.evaluate(`[...document.querySelectorAll("#space-top li")].length`)).toBe(2);
    await click("#space-describe");
    await waitFor(`!!${q("#space-description-input")}`);
    await type("#space-description-input", "Notes on **quantum mechanics**. Start with [[Hamiltonian]].");
    await click("#space-description-save");
    await waitFor(`${q("#space-description-body a.wikilink")}?.textContent === "Hamiltonian"`);
    expect(await view.evaluate(`${q("#space-description-body strong")}?.textContent`)).toBe("quantum mechanics");

    // Pin a note from its page; it shows above the others.
    await click("#space-description-body a.wikilink");
    await waitFor(`${q("#note-title")}?.textContent === "Hamiltonian" && !!${q("#note-pin")}`);
    await click("#note-pin");
    await waitFor(`${q("#note-pin")}?.textContent.trim() === "Unpin"`);
    await clickText("#space-bar a", "Physics research");
    await waitFor(
        `[...document.querySelectorAll("#space-pinned a")].map((a) => a.querySelector("span")?.textContent).join() === "Hamiltonian"`,
    );
});

test("a reader sees only what is shared with them, without edit controls", async () => {
    const tree = (await (await call(server.url, owner, "notes.tree", { spaceId })).json()) as {
        id: string;
        title: string;
    }[];
    const hamiltonian = tree.find((note) => note.title === "Hamiltonian");
    expect(hamiltonian).toBeDefined();
    await call(server.url, owner, "spaces.members.add", { spaceId, username: reader.username, role: "reader" });
    await call(server.url, owner, "notes.update", {
        noteId: hamiltonian?.id,
        fields: {
            title: "Hamiltonian",
            body: "Shared: $H$. Also [[Schrödinger]].",
            parentId: null,
            tags: [],
            properties: [{ key: "Units", value: "joules" }],
            visibility: "members",
            sharedWith: [],
        },
    });

    await logInView(view, server.url, reader, `/spaces/${spaceId}`);
    await waitFor(
        `${q("#space-role")}?.textContent === "reader" && ${q("#note-tree")}?.textContent.includes("Hamiltonian")`,
    );
    expect(await view.evaluate(`${q("#note-tree")}.textContent.includes("Schrödinger")`)).toBe(false);
    // The front page: the description and the pin they can read, nothing to change them.
    await waitFor(`${q("#space-pinned")}?.textContent.includes("Hamiltonian")`);
    expect(await view.evaluate(`!!${q("#space-description-body")} && !${q("#space-describe")}`)).toBe(true);
    expect(await view.evaluate(`[...document.querySelectorAll("a")].some((a) => a.textContent === "New note")`)).toBe(
        false,
    );

    await clickText("#note-tree a", "Hamiltonian");
    await waitFor(`${q("#note-title")}?.textContent === "Hamiltonian" && !!${q("#note-properties")}`);
    // The link to the private note is plain text, and nothing offers to edit.
    expect(await view.evaluate(`${q("#note-body .wikilink.unknown")}?.textContent`)).toBe("Schrödinger");
    expect(await view.evaluate(`[...document.querySelectorAll("#note a")].some((a) => a.textContent === "Edit")`)).toBe(
        false,
    );

    // Opening the private note directly: the same as a note that does not exist.
    const schrodinger = tree.find((note) => note.title === "Schrödinger");
    await view.navigate(new URL(`/spaces/${spaceId}/notes/${schrodinger?.id}`, server.url).href);
    await waitFor(`${q("#note-error")}?.textContent.includes("no such note")`);
});

test("the shell: a sidebar column on wide screens, a drawer behind the menu on phones", async () => {
    const sidebarShown = `getComputedStyle(${q("#app-sidebar")}).visibility === "visible"`;
    const menu = '[aria-controls="app-sidebar"]';

    await view.resize(1280, 800);
    // Inside a space (on one of its notes), its link in the sidebar is marked.
    await waitFor(`${sidebarShown} && getComputedStyle(${q(menu)}).display === "none"`);
    await waitFor(
        `[...document.querySelectorAll("#app-sidebar a")].find((a) => a.textContent === "Physics research")?.className.includes("active_true")`,
    );

    await view.resize(390, 844);
    await waitFor(`!(${sidebarShown}) && ${q(menu)}.getAttribute("aria-expanded") === "false"`);
    await click(menu);
    await waitFor(`${sidebarShown} && ${q(menu)}.getAttribute("aria-expanded") === "true"`);
    // Following a link closes the drawer.
    await clickText("#app-sidebar a", "Spaces");
    await waitFor(`location.pathname === "/" && !(${sidebarShown})`);
    // So does Escape.
    await click(menu);
    await waitFor(sidebarShown);
    await view.evaluate(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true)`);
    await waitFor(`!(${sidebarShown}) && document.activeElement === ${q(menu)}`);
});
