// The app in a browser: a space, notes linking to each other, math, and a reader's view.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { importRules } from "../server/rules/import.ts";
import { buildRows } from "../server/rules/rows.ts";
import { folderStorage } from "../server/storage.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";
import { smallCodex } from "./rules-codex.ts";

const files = join(import.meta.dir, "..", ".data", "test-files", `browser-${crypto.randomUUID()}`);

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let owner: TestUser;
let reader: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    // The rules, for [[spell:…]] completion.
    await importRules(database.db, buildRows(smallCodex()).rows);
    server = startServer({ port: 0, db: database.db, storage: folderStorage(files), discord: fakeDiscord.login });
    [owner, reader] = [await signUp(server.url), await signUp(server.url)];
    view = new Bun.WebView();
    await logInView(view, server.url, owner, "/");
}, 30_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
    await rm(files, { recursive: true, force: true });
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
/** Replaces the note's text (a CodeMirror editor) the way a person would: select all, then type. */
async function writeText(text: string) {
    // Below lg the rail comes first, so the editor can start under the fold; `click` never scrolls.
    await view.scrollTo("#note-body-input .cm-content");
    await view.click("#note-body-input .cm-content");
    await view.press("a", { modifiers: ["Control"] });
    await view.type(text);
}
/** The note's text in the editor, as the form will save it. */
const bodyValue = `${q("#note-body-value")}.value`;
/** Clicks the first element matching `selector` whose text is `text`. */
const clickText = (selector: string, text: string) =>
    view.evaluate(
        `([...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.trim() === ${JSON.stringify(text)}).click(), true)`,
    );

let spaceId = "";

test("start a space, write a note with math and a link to a note to come", async () => {
    // The scope menu's "+" opens the same dialog as the home page's button; Cancel closes it.
    await waitFor(`!!${q("#scope-button")}`);
    await click("#scope-button");
    await waitFor(`${q("#scope")}.matches(":popover-open")`);
    await click("#scope-new-space");
    await waitFor(`${q("#space-dialog")}?.open && !${q("#scope")}.matches(":popover-open")`);
    await clickText("#space-dialog button", "Cancel");
    await waitFor(`!${q("#space-dialog")}`);

    await click("#space-open-create");
    await waitFor(`${q("#space-dialog")}?.open && document.activeElement?.id === "space-new"`);
    await type("#space-new", "Physics");
    // The guide is on by default; this flow wants an empty space (tests/starter.test.ts covers the guide).
    expect(await view.evaluate(`${q("#space-starter")}.checked`)).toBe(true);
    await click("#space-starter");
    await click("#space-create");
    await waitFor("/^\\/spaces\\/[0-9A-Z]{26}$/.test(location.pathname)");
    spaceId = String(await view.evaluate("location.pathname.split('/')[2]"));
    await waitFor(`${q("#space-name")}?.textContent === "Physics" && !!${q("#space-empty")}`);

    await clickText("a", "New note");
    await waitFor(`!!${q("#note-editor")}`);
    await type("#note-title-input", "Schrödinger");
    await type("#note-tags", "quantum, #waves, Quantum");
    await writeText("Evolves by $i\\hbar\\,\\partial_t\\psi = \\hat H\\psi$, see [[Hamiltonian]].");
    // Write (the default): live preview in the editor itself, the math rendered, the link a chip marked missing.
    await waitFor(
        `!!${q("#note-body-input .cm-math math")} && ${q("#note-body-input .cm-wikilink-missing")}?.textContent === "Hamiltonian"`,
    );
    // Split, which the tests after keep (the view is remembered): the text as written, beside the Preview pane,
    // the server's rendering, links and math included.
    await clickText("#note-editor [role=group] button", "Split");
    await waitFor(
        `!${q("#note-body-input .cm-math")} && !!${q("#note-preview math")} && ${q("#note-preview a.wikilink.missing")}?.textContent === "Hamiltonian"`,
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
        `location.pathname === "/spaces/${spaceId}/edit/new" && ${q("#note-title-input")}?.value === "Hamiltonian"`,
    );
    await writeText("The energy: $$\\hat H = -\\frac{\\hbar^2}{2m}\\nabla^2 + V$$");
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
    await writeText(`<img src=x onerror="window.__pwned = true"> and [[Hamiltonian]]`);
    await click("#note-save");
    await waitFor(`${q("#note-body")}?.textContent.includes("<img src=x")`);
    expect(await view.evaluate("window.__pwned === undefined && !document.querySelector('#note-body img')")).toBe(true);
});

test("the editor completes [[links]] from the space's titles, and Ctrl+S saves and stays", async () => {
    await clickText("#note a", "Edit");
    await waitFor(`!!${q("#note-editor")} && !!${q("#note-body-input .cm-content")}`);
    // The text has focus, and the bar's New note is gone (it would leave the editor).
    await waitFor(`!!document.activeElement?.closest("#note-body-input")`);
    expect(
        await view.evaluate(`[...document.querySelectorAll("#space-bar a")].some((a) => a.textContent === "New note")`),
    ).toBe(false);
    await writeText("Energy: [[Hamil");
    await waitFor(`${q(".cm-tooltip-autocomplete")}?.textContent.includes("Hamiltonian")`);
    // Clicked, not Enter: CodeMirror ignores Enter for a moment after the list opens (its
    // interactionDelay), which a test hits and a person does not.
    await view.click(".cm-tooltip-autocomplete li");
    await waitFor(`${bodyValue} === "Energy: [[Hamiltonian]]"`);
    // After `spell:`, the rules' spells by name, from the server.
    await view.type(" [[spell:fire");
    await waitFor(`${q(".cm-tooltip-autocomplete")}?.textContent.includes("spell:Fireball")`);
    await view.click(".cm-tooltip-autocomplete li");
    await waitFor(`${bodyValue} === "Energy: [[Hamiltonian]] [[spell:Fireball]]"`);
    const editing = (await view.evaluate("location.pathname")) as string;
    await view.press("s", { modifiers: ["Control"] });
    await waitFor(`${q("#note-saved")}?.textContent.startsWith("Saved")`);
    expect(await view.evaluate("location.pathname")).toBe(editing);

    // Unsaved changes: leaving asks first, and staying keeps them.
    await view.press("End");
    await view.type(" more");
    await waitFor(`${q("#note-saved")}?.textContent === "Unsaved changes"`);
    await view.evaluate("(window.confirm = () => false, true)");
    await clickText("#note-editor button", "Cancel");
    await Bun.sleep(100);
    expect(await view.evaluate("location.pathname")).toBe(editing);
    await view.evaluate("(window.confirm = () => true, true)");
    await clickText("#note-editor button", "Cancel");
    // What Ctrl+S saved, not the discarded end.
    await waitFor(`${q("#note-body a.wikilink:not(.missing)")}?.textContent === "Hamiltonian"`);
    expect(await view.evaluate(`${q("#note-body")}.textContent.includes("more")`)).toBe(false);
    expect(await view.evaluate(`${q("#note-body a.wikilink.rules")}?.getAttribute("href")`)).toBe(
        "/pathfinder/spells/spell:fireball",
    );
});

test("a note's History has the note in its breadcrumb", async () => {
    await click("#note-history-link");
    await waitFor(`!!${q("#history-versions")}`);
    await waitFor(
        `[...document.querySelectorAll("#space-bar li")].map((li) => li.textContent).join("|") === "Physics|Schrödinger|History"`,
    );
    await clickText("#space-bar a", "Schrödinger");
    await waitFor(`${q("#note-title")}?.textContent === "Schrödinger"`);
});

test("a tag on a note's page filters the sidebar; Escape in the filter clears it", async () => {
    await clickText("#note button", "quantum");
    await waitFor(`${q("#note-tree")}?.textContent === "Schrödinger"`);
    expect(await view.evaluate(`${q("[aria-label=Tags] button[aria-pressed=true]")}?.textContent`)).toContain(
        "quantum",
    );
    await view.click("#note-filter");
    await view.press("Escape");
    await waitFor(`${q("#note-tree")}?.textContent.includes("Hamiltonian")`);
});

test("the owner renames the space from the pencil next to its name", async () => {
    // Through the scope switcher in the bar: the menu opens under it, the space is in it.
    await click("#scope-button");
    await waitFor(`${q("#scope")}.matches(":popover-open")`);
    await clickText("#scope a", "Physics");
    await waitFor(
        `location.pathname === "/spaces/${spaceId}" && !!${q("#space-home")} && !${q("#scope")}.matches(":popover-open")`,
    );
    await click("#space-rename");
    await waitFor(`${q("#space-rename-dialog")}.open && ${q("#space-rename-input")}.value === "Physics"`);
    await type("#space-rename-input", "Physics research");
    await click("#space-rename-save");
    // The dialog closes; the header, the scope in the bar and the tab title follow.
    await waitFor(
        `!${q("#space-rename-dialog")}.open && ${q("#space-name")}.textContent === "Physics research" && ${q("#scope-name")}.textContent === "Physics research" && document.title.startsWith("Physics research")`,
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

    // Pin a note from its page; it shows above the others, and no longer among them.
    await click("#space-description-body a.wikilink");
    await waitFor(`${q("#note-title")}?.textContent === "Hamiltonian" && !!${q("#note-pin")}`);
    await click("#note-pin");
    await waitFor(`${q("#note-pin")}?.textContent.includes("Unpin")`);
    await clickText("#space-bar a", "Physics research");
    await waitFor(
        `[...document.querySelectorAll("#space-pinned a")].map((a) => a.querySelector("span")?.textContent).join() === "Hamiltonian"`,
    );
    expect(
        await view.evaluate(
            `[...document.querySelectorAll("#space-top a")].map((a) => a.querySelector("span")?.textContent).join()`,
        ),
    ).not.toContain("Hamiltonian");
    expect(await view.evaluate(`[...document.querySelectorAll("#space-top li")].length`)).toBe(1);
});

/** Chooses a one-pixel PNG in a file input, as a person picking a file would. */
const choosePng = (selector: string, name: string) =>
    view.evaluate(`(() => {
        const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
        const files = new DataTransfer();
        files.items.add(new File([bytes], ${JSON.stringify(name)}, { type: "image/png" }));
        const input = ${q(selector)};
        input.files = files.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
    })()`);

test("images: a portrait in the rail, and one in the text", async () => {
    await view.navigate(new URL(`/spaces/${spaceId}/edit/new`, server.url).href);
    await waitFor(`!!${q("#note-editor")}`);
    await type("#note-title-input", "Lab");
    await choosePng("#note-portrait-input", "bench.png");
    await waitFor(`${q("#note-portrait-preview")}?.getAttribute("src")?.startsWith("/files/spaces/")`);
    await writeText("The bench:");
    await choosePng("#note-attach-input", "laser setup.png");
    // The Markdown goes in on a line of its own, and the preview shows the image.
    await waitFor(
        `/^The bench:\\n\\n!\\[laser setup\\]\\(\\/files\\/spaces\\/.+\\.png\\)$/.test(${bodyValue}) && !!${q("#note-preview img")}`,
    );
    // Pasting an image uploads it too, at the cursor (the end of the text).
    await view.evaluate(`(() => {
        const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
        const data = new DataTransfer();
        data.items.add(new File([bytes], "mirror.png", { type: "image/png" }));
        ${q("#note-body-input .cm-content")}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
        return true;
    })()`);
    await waitFor(`/\\n\\n!\\[mirror\\]\\(\\/files\\/spaces\\/.+\\.png\\)$/.test(${bodyValue})`);
    await click("#note-save");
    await waitFor(`${q("#note-title")}?.textContent === "Lab" && !!${q("#note-portrait")} && !!${q("#note-body img")}`);
    // The images load.
    await waitFor(
        `${q("#note-portrait")}.naturalWidth === 1 && [...document.querySelectorAll("#note-body img")].every((img) => img.naturalWidth === 1)`,
    );
    expect(await view.evaluate(`document.querySelectorAll("#note-body img").length`)).toBe(2);
    // Narrow (the view's 800px), the rail comes above the text; wide, it sits to the right.
    const railBox = `${q("#note-portrait")}.closest("aside").getBoundingClientRect()`;
    const bodyBox = `${q("#note-body")}.getBoundingClientRect()`;
    expect(await view.evaluate(`${railBox}.bottom <= ${bodyBox}.top`)).toBe(true);
    await view.resize(1280, 720);
    await waitFor(`${railBox}.left >= ${bodyBox}.right`);
    await view.resize(800, 600);
});

test("constructs: drawn in the editor, suggested after :::, rendered on the page, tabs that switch", async () => {
    await view.navigate(new URL(`/spaces/${spaceId}/edit/new`, server.url).href);
    await waitFor(`!!${q("#note-body-input .cm-content")}`);
    await type("#note-title-input", "Constructs");
    await writeText(
        [
            "> [!warning] Careful",
            "> Hot.",
            "",
            "::::tabs",
            ":::tab First",
            "One",
            ":::",
            ":::tab Second",
            "Two",
            ":::",
            "::::",
            "",
            ":::",
        ].join("\n"),
    );
    // The callout's first line in its tone, the containers' lines marked.
    await waitFor(`!!${q(".cm-callout-head.cm-callout-gold")} && !!${q(".cm-block-mark")}`);
    // `:::` offers the constructs.
    await waitFor(`${q(".cm-tooltip-autocomplete")}?.textContent.includes("infobox")`);
    await view.type("info");
    await waitFor(`document.querySelectorAll(".cm-tooltip-autocomplete li").length === 1`);
    await view.click(".cm-tooltip-autocomplete li");
    await waitFor(`${bodyValue}.endsWith(":::infobox")`);
    await view.type(" Facts\nBorn: today\n:::");
    await waitFor(`!!${q("#note-preview .md-infobox")} && !!${q("#note-preview .callout")}`);
    await click("#note-save");

    await waitFor(`${q("#note-title")}?.textContent === "Constructs" && !!${q("#note-body .md-tabs")}`);
    expect(await view.evaluate(`${q("#note-body .callout-title")}.textContent`)).toBe("Careful");
    expect(await view.evaluate(`${q("#note-body .md-infobox-title")}.textContent`)).toBe("Facts");
    const shown = `[...document.querySelectorAll("#note-body .md-tab-panel")].filter((p) => getComputedStyle(p).display !== "none").map((p) => p.textContent.trim()).join()`;
    expect(await view.evaluate(shown)).toBe("One");
    await clickText("#note-body .md-tab-label", "Second");
    await waitFor(`${shown} === "Two"`);
});

test("the Insert menu wraps the selected lines in a construct, in a bar that sticks", async () => {
    await clickText("#note a", "Edit");
    await waitFor(`!!${q("#note-body-input .cm-content")}`);
    expect(await view.evaluate(`getComputedStyle(${q("[role=toolbar]")}).position`)).toBe("sticky");
    await writeText("Hot stuff");
    await view.press("a", { modifiers: ["Control"] });
    await click("#note-insert");
    await waitFor(`${q("#note-insert-menu")}.matches(":popover-open")`);
    await clickText("#note-insert-menu button", "Warning");
    await waitFor(`!${q("#note-insert-menu")}.matches(":popover-open")`);
    await waitFor(`${bodyValue}.trimEnd() === "> [!warning] Warning\\n> Hot stuff"`);
    // The title is selected: typing replaces it.
    await view.type("Careful");
    await waitFor(`${bodyValue}.trimEnd() === "> [!warning] Careful\\n> Hot stuff"`);
    await click("#note-save");
    await waitFor(`${q("#note-body .callout-title")}?.textContent === "Careful"`);
});

test("a query: the space's tags suggested inside it, its notes in the preview and on the page", async () => {
    await view.navigate(new URL(`/spaces/${spaceId}/edit/new`, server.url).href);
    await waitFor(`!!${q("#note-body-input .cm-content")}`);
    // A new note without a title starts on its title.
    await waitFor(`document.activeElement === ${q("#note-title-input")}`);
    await type("#note-title-input", "Queries");
    await writeText("```query\nlist from #quan");
    await waitFor(`${q(".cm-tooltip-autocomplete")}?.textContent.includes("quantum")`);
    await view.click(".cm-tooltip-autocomplete li");
    await view.type("\n```");
    await waitFor(`${bodyValue} === "\`\`\`query\\nlist from #quantum\\n\`\`\`"`);
    await waitFor(`${q("#note-preview .md-query-list")}?.textContent.includes("Schrödinger")`);
    // Ctrl+S on a new note: the address becomes the note's, and the same editor stays.
    await view.evaluate(`(window.__editor = ${q("#note-body-input")}, true)`);
    await view.press("s", { modifiers: ["Control"] });
    await waitFor(
        `/^\\/spaces\\/[0-9A-Z]{26}\\/edit\\/[0-9A-Z]{26}$/.test(location.pathname) && ${q("#note-saved")}?.textContent.startsWith("Saved")`,
    );
    expect(await view.evaluate(`window.__editor === ${q("#note-body-input")}`)).toBe(true);
    await click("#note-save");
    await waitFor(`${q("#note-title")}?.textContent === "Queries" && !!${q("#note-body .md-query-list a")}`);
    // Its link opens the note, in place.
    await clickText("#note-body .md-query-list a", "Schrödinger");
    await waitFor(`${q("#note-title")}?.textContent === "Schrödinger"`);
});

test("a query reads its note as this: the preview follows the form's properties; bad names are refused", async () => {
    await view.navigate(new URL(`/spaces/${spaceId}/edit/new`, server.url).href);
    await waitFor(`!!${q("#note-body-input .cm-content")}`);
    await type("#note-title-input", "Wanted");
    await click("#note-add-property");
    const name = `document.querySelectorAll("#note-editor input[aria-label=Property]")[0]`;
    const value = `document.querySelectorAll("#note-editor input[aria-label=Value]")[0]`;
    const set = (input: string, text: string) =>
        view.evaluate(
            `(() => { const el = ${input}; el.value = ${JSON.stringify(text)}; el.dispatchEvent(new InputEvent("input", { bubbles: true })); return true; })()`,
        );
    await waitFor(`!!${name}`);
    // No browser or password manager fills the form: a property's Name is not the reader's name.
    expect(
        await view.evaluate(
            `[...document.querySelectorAll("#note-editor :is(input, select, textarea)")]
                .filter((el) => !["checkbox", "file", "hidden"].includes(el.type))
                .map((el) => el.getAttribute("autocomplete") + " " + el.getAttribute("data-form-type"))
                .filter((attributes) => attributes !== "off other")`,
        ),
    ).toEqual([]);
    await set(name, "Wanted");
    await set(value, "Schrödinger");
    await writeText("```query\nlist where file.title = this.Wanted\n```");
    await waitFor(`${q("#note-preview .md-query-list")}?.textContent === "Schrödinger"`);
    // Not saved yet, and the preview already follows a changed value.
    await set(value, "Hamiltonian");
    await waitFor(`${q("#note-preview .md-query-list")}?.textContent === "Hamiltonian"`);

    // A name that is not letters and digits: refused, the editor stays.
    await set(name, "Wanted list");
    await click("#note-save");
    await waitFor(`${q("#note-editor-error")}?.textContent.includes('"Wanted list" cannot be a property\\'s name')`);
    expect(await view.evaluate("location.pathname.endsWith('/edit/new')")).toBe(true);

    await set(name, "Wanted");
    await click("#note-save");
    await waitFor(
        `${q("#note-title")}?.textContent === "Wanted" && ${q("#note-body .md-query-list")}?.textContent === "Hamiltonian"`,
    );
});

test("a save over someone else's: the dialog shows what would change, and saving over it works", async () => {
    const note = (await (
        await call(server.url, owner, "notes.create", {
            spaceId,
            fields: {
                title: "Contested",
                body: "Start.",
                parentId: null,
                tags: [],
                properties: [],
                visibility: "members",
                sharedWith: [],
            },
        })
    ).json()) as { id: string };
    await view.navigate(new URL(`/spaces/${spaceId}/edit/${note.id}`, server.url).href);
    await waitFor(`!!${q("#note-body-input .cm-content")}`);
    await writeText("Mine.");
    // Someone else saves while this editor is open.
    await call(server.url, owner, "notes.update", {
        noteId: note.id,
        fields: {
            title: "Contested",
            body: "Theirs.",
            parentId: null,
            tags: [],
            properties: [],
            visibility: "members",
            sharedWith: [],
        },
    });
    await click("#note-save");
    await waitFor(`${q("#note-conflict")}?.open === true`);
    expect(await view.evaluate(`${q("#note-conflict-diff [data-kind=removed]")}?.textContent`)).toBe("Theirs.");
    expect(await view.evaluate(`${q("#note-conflict-diff [data-kind=added]")}?.textContent`)).toBe("Mine.");
    await click("#note-conflict-mine");
    await waitFor(
        `${q("#note-title")}?.textContent === "Contested" && ${q("#note-body")}?.textContent.includes("Mine.")`,
    );

    // The history has all three; bringing back theirs is a fourth.
    await clickText("#note a", "History");
    await waitFor(`document.querySelectorAll("#history-versions button").length === 3`);
    await click(`#history-versions button[data-version="2"]`);
    await waitFor(`${q("#version-detail [data-kind=added]")}?.textContent === "Theirs."`);
    await click("#history-restore");
    await waitFor(
        `document.querySelectorAll("#history-versions button").length === 4 && ${q("#history-versions button")}.textContent.includes("Restored")`,
    );
});

test("a note deleted from its page comes back with Undo, or later from the trash", async () => {
    // From the history page, back to the note through the breadcrumb, then its menu's Delete.
    await clickText("#space-bar a", "Contested");
    await waitFor(`${q("#note-title")}?.textContent === "Contested"`);
    // Nothing asks (a question would be refused here): it goes, and a toast offers to undo it.
    await view.evaluate("(window.confirm = () => false, true)");
    await click("#note-delete");
    // At the top of the space: back to its front page.
    await waitFor(`location.pathname === "/spaces/${spaceId}" && !!${q("#space-home")}`);
    await view.evaluate("(window.confirm = () => true, true)");
    await waitFor(`${q("#toaster li")}?.textContent.includes("Deleted “Contested”.")`);
    await clickText("#toaster button", "Undo");
    await waitFor(`${q("#note-title")}?.textContent === "Contested" && !${q("#toaster li")}`);

    await click("#note-delete");
    await waitFor(`location.pathname === "/spaces/${spaceId}" && !!${q("#space-home")}`);
    await view.navigate(new URL(`/spaces/${spaceId}/trash`, server.url).href);
    await waitFor(`${q("#trash")}?.textContent.includes("Contested")`);
    expect(
        await view.evaluate(`[...document.querySelectorAll("#space-bar li")].map((li) => li.textContent).join("|")`),
    ).toBe("Physics research|Trash");
    await clickText("#trash button", "Restore");
    await waitFor(
        `${q("#note-title")}?.textContent === "Contested" && ${q("#note-body")}?.textContent.includes("Theirs.")`,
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

test("Ctrl+K searches everything the caller may open; Enter goes to the selected result", async () => {
    await view.navigate(new URL("/", server.url).href);
    await waitFor(`!!${q("#palette-button")} && !${q("#palette")}.open`);
    await view.press("k", { modifiers: ["Control"] });
    await waitFor(`${q("#palette")}.open && document.activeElement === ${q("#palette-input")}`);
    await type("#palette-input", "hamil");
    await waitFor(
        `${q("#palette-option-0")}?.textContent.startsWith("Hamiltonian") && ${q("#palette-option-0")}.getAttribute("aria-selected") === "true"`,
    );
    await view.press("Enter");
    await waitFor(`!${q("#palette")}.open && location.pathname.startsWith("/spaces/${spaceId}/notes/")`);
    await waitFor(`${q("#scope-name")}?.textContent === "Physics research"`);

    // Nothing found says so; Escape closes it.
    await click("#palette-button");
    await type("#palette-input", "zzzz no such thing");
    await waitFor(`${q("#palette-results")}.textContent.includes("Nothing by that name")`);
    await view.press("Escape");
    await waitFor(`!${q("#palette")}.open`);

    // It opens empty again, on suggestions: inside a space, its recent notes first (New note
    // only for those who can write: this is the reader).
    await click("#palette-button");
    await waitFor(
        `${q("#palette")}.open && ${q("#palette-input")}.value === "" && ${q("#palette-results [role=group]")}?.getAttribute("aria-label") === "Recent in Physics research"`,
    );
    const suggested = String(
        await view.evaluate(
            `[...document.querySelectorAll("#palette-results [role=option]")].map((a) => a.textContent).join("|")`,
        ),
    ).split("|");
    expect(suggested).toEqual([
        "Hamiltonian",
        "Contested",
        "Spells",
        "Feats",
        "Spellbooks",
        "Gallery",
        "Chat",
        "All spaces",
    ]);
    await view.press("Escape");
    await waitFor(`!${q("#palette")}.open`);
});

test("the shell: a sidebar column on wide screens, a drawer behind the menu on phones", async () => {
    const sidebarShown = `getComputedStyle(${q("#app-sidebar")}).visibility === "visible"`;
    const menu = '[aria-controls="app-sidebar"]';

    await view.resize(1280, 800);
    // Inside a space (on one of its notes), the bar names it and the sidebar holds its notes.
    await waitFor(`${sidebarShown} && getComputedStyle(${q(menu)}).display === "none"`);
    await waitFor(
        `${q("#scope-name")}.textContent === "Physics research" && !!${q('#app-sidebar a[href*="/notes/"]')}`,
    );

    await view.resize(390, 844);
    await waitFor(`!(${sidebarShown}) && ${q(menu)}.getAttribute("aria-expanded") === "false"`);
    await click(menu);
    await waitFor(`${sidebarShown} && ${q(menu)}.getAttribute("aria-expanded") === "true"`);
    // Following a link closes the drawer.
    await click(`#app-sidebar a[href*="/notes/"]`);
    await waitFor(`location.pathname.includes("/notes/") && !(${sidebarShown})`);
    // So does Escape.
    await click(menu);
    await waitFor(sidebarShown);
    await view.evaluate(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true)`);
    await waitFor(`!(${sidebarShown}) && document.activeElement === ${q(menu)}`);
});

test("the owner deletes a space: the dialog counts what goes and waits for its name", async () => {
    // A user of its own: logging the view in as the reader ended the owner's session.
    const deleter = await signUp(server.url);
    const doomed = (await (await call(server.url, deleter, "spaces.create", { name: "Doomed" })).json()) as {
        id: string;
    };
    await call(server.url, deleter, "notes.create", {
        spaceId: doomed.id,
        fields: {
            title: "Last words",
            body: "",
            parentId: null,
            tags: [],
            properties: [],
            visibility: "private",
            sharedWith: [],
        },
    });
    await logInView(view, server.url, deleter, `/spaces/${doomed.id}`);
    await waitFor(`${q("#space-name")}?.textContent === "Doomed" && !!${q("#space-delete")}`);

    await click("#space-delete");
    await waitFor(
        `${q("#space-delete-dialog")}.open && ${q("#space-delete-losses")}?.textContent.includes("1 note") && document.activeElement === ${q("#space-delete-name")}`,
    );
    const confirm = `${q("#space-delete-confirm")}.disabled`;
    expect(await view.evaluate(confirm)).toBe(true);
    // Close is not enough: the name, exactly.
    await type("#space-delete-name", "doomed");
    expect(await view.evaluate(confirm)).toBe(true);
    await type("#space-delete-name", "Doomed");
    await waitFor(`!${confirm}`);
    await click("#space-delete-confirm");

    // Home, without it.
    await waitFor(`location.pathname === "/" && !!${q("#app-sidebar")}`);
    await waitFor(`![...document.querySelectorAll("#app-sidebar a")].some((a) => a.textContent.includes("Doomed"))`);
    expect((await call(server.url, deleter, "spaces.get", { spaceId: doomed.id })).status).toBe(404);
});
