// The spellbook pages in a browser: visitors are asked to log in; an owner creates a character
// through the form, adds spells, prepares and casts them, spends spontaneous slots, sees what a
// bloodline grants, opens a spell over the spellbook, and adds one from the spell list. The data
// is the small codex (rules-codex.ts).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, logInView, signUp, type TestUser } from "./auth-helpers.ts";
import { smallCodex } from "./rules-codex.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let owner: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    // Spell levels set apart, as in rules.test.ts: the small codex has every spell at wizard 3.
    const codex = smallCodex();
    for (const spell of codex.spells) {
        if (spell.key === "spell:gate") spell.levels = [{ class: "wizard", level: 9 }];
        if (spell.key === "spell:elemental-body-iv") spell.levels = [{ class: "wizard", level: 8 }];
    }
    await importRules(database.db, buildRows(codex).rows);
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    owner = await signUp(server.url);
    view = new Bun.WebView();
    await view.navigate(server.url.href);
    await view.resize(1280, 800);
}, 30_000);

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
    const page = await view.evaluate(
        "location.pathname + location.search + ': ' + (document.querySelector('main')?.innerText ?? '').slice(0, 300)",
    );
    throw new Error(`Timed out waiting for: ${script}; at ${page}`);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const click = (selector: string) => view.evaluate(`(${q(selector)}.click(), true)`);
/** Sets a control's value and sends the event its page listens to. */
const set = (selector: string, value: string, event = "change") =>
    view.evaluate(
        `(() => { const el = ${q(selector)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })); return true; })()`,
    );
const mainText = (text: string) => `document.querySelector("main").innerText.includes(${JSON.stringify(text)})`;
const tab = (name: string) =>
    view.evaluate(
        `([...document.querySelectorAll("nav[aria-label=Spellbook] a")].find((a) => a.textContent === ${JSON.stringify(name)}).click(), true)`,
    );

async function createCharacter(fields: object): Promise<string> {
    const response = await call(server.url, owner, "characters.create", fields);
    expect(response.status).toBe(200);
    return ((await response.json()) as { id: string }).id;
}

test("a visitor is asked to log in", async () => {
    await view.navigate(new URL("/pathfinder/characters", server.url).href);
    await waitFor(`${mainText("Log in")} && !${q("#new-character")}`);
});

test("a character is created through the form and opens on its day", async () => {
    await logInView(view, server.url, owner, "/pathfinder/characters");
    await waitFor(`!!${q("#new-character")} && ${mainText("No characters yet")}`);
    await click("#new-character");
    await waitFor(`${q("#character-form")}?.open && ${q("#character-class")}?.options.length > 1`);
    await set("#character-name", "Ezren", "input");
    await set("#character-class", "class:wizard");
    await set("#character-level", "5");
    await set("#slots-3", "2");
    await click("#character-form button[type=submit]");
    await waitFor(`${q("#character-name-title")}?.textContent === "Ezren" && ${mainText("WIZARD 5")}`);
    expect(await view.evaluate("location.pathname")).toMatch(/^\/pathfinder\/characters\/[0-9A-Z]{26}$/);
    // Slots but nothing prepared yet.
    await waitFor(mainText("Nothing prepared."));
});

test("spells are added from the dialog, prepared, and ticked off as cast", async () => {
    await tab("Spellbook");
    await waitFor(`location.search === "?tab=book" && !!${q("#add-spells-button")}`);
    await click("#add-spells-button");
    // The wizard's list at its castable levels (cantrips and 3): Fireball, not Gate.
    await waitFor(`${q("#add-spells")}?.open && !!${q('#add-spells-results button[aria-label="Add Fireball"]')}`);
    expect(await view.evaluate(`${q("#add-spells-results")}.textContent.includes("Gate")`)).toBe(false);
    await click('#add-spells-results button[aria-label="Add Fireball"]');
    await waitFor(`!!${q('#add-spells-results button[aria-label="Fireball added"]')}`);
    await view.evaluate(`(${q("#add-spells")}.close(), true)`);
    await waitFor(`!${q("#add-spells")} && ${mainText("1 KNOWN")}`);

    await click('button[aria-label="Prepare Fireball"]');
    await waitFor(`${mainText("1/2 PREPARED")} && !!${q('[aria-label="Prepared 1 times"]')}`);

    await tab("Today");
    await waitFor(`!!${q('input[aria-label="Cast Fireball"]')}`);
    await click('input[aria-label="Cast Fireball"]');
    await waitFor(`${q('input[aria-label="Cast Fireball"]')}.checked && ${mainText("0 LEFT")}`);

    // Rest: a new day.
    await click("#rest-button");
    await view.evaluate(
        `([...document.querySelectorAll("#rest button")].find((b) => b.textContent.includes("Restore")).click(), true)`,
    );
    await waitFor(`!${q('input[aria-label="Cast Fireball"]')}.checked && ${mainText("1 LEFT")}`);
});

test("a spell opens over the spellbook and closing returns to it", async () => {
    await view.evaluate(`(document.querySelector("main section[aria-label] a span").click(), true)`);
    await waitFor(`${q("#spell")}?.open && ${q("#spell-title")}.textContent === "Fireball"`);
    expect(await view.evaluate("location.pathname")).toMatch(/\/spells\/spell:fireball$/);
    await view.evaluate(`(${q("#spell")}.close(), true)`);
    await waitFor(`!${q("#spell")} && !location.pathname.includes("/spells/") && !!${q("#character-name-title")}`);
});

test("a spontaneous caster spends slots; a bloodline grants spells", async () => {
    const id = await createCharacter({
        name: "Seoni",
        classId: "class:wizard",
        level: 7,
        prepared: false,
        slots: [0, 0, 0, 3, 0, 0, 0, 0, 0, 0],
        sources: [{ type: "bloodline", sourceId: "bloodline:arcane" }],
    });
    await call(server.url, owner, "characters.spells.set", { id, spellId: "spell:fireball", level: 3 });
    await view.navigate(new URL(`/pathfinder/characters/${id}`, server.url).href);
    await waitFor(`${q("#slots-left-3")}?.textContent === "3/3 left"`);
    await click('button[aria-label="Cast Fireball"]');
    await waitFor(`${q("#slots-left-3")}.textContent === "2/3 left"`);
    await click('button[aria-label="Restore a level 3 slot"]');
    await waitFor(`${q("#slots-left-3")}.textContent === "3/3 left"`);

    await tab("Granted");
    // Fireball, at class level 7; already known (a tag: innerText has it in capitals).
    await waitFor(`${mainText("Arcane bloodline")} && ${mainText("KNOWN")}`);
});

test("the spell list's dialog adds a spell to a spellbook", async () => {
    await view.navigate(new URL("/pathfinder/spells/spell:gate", server.url).href);
    await waitFor(`${q("#spell")}?.open && !!${q("#add-to-spellbook-button")}`);
    await click("#add-to-spellbook-button");
    await waitFor(`[...document.querySelectorAll("#add-to-spellbook button")].length === 2`);
    await view.evaluate(
        `([...document.querySelectorAll("#add-to-spellbook button")].find((b) => b.textContent.startsWith("Ezren")).click(), true)`,
    );
    // At its level on the character's class list.
    await waitFor(`${q("#spell [role=status]")}?.textContent === "Added to Ezren (level 9)"`);
});

test("editing renames; deleting goes back to the list", async () => {
    const id = await createCharacter({ name: "Temp", classId: "class:wizard", level: 1, prepared: true });
    await view.navigate(new URL(`/pathfinder/characters/${id}`, server.url).href);
    await waitFor(`${q("#character-name-title")}?.textContent === "Temp"`);
    await click("#edit-character");
    await waitFor(`${q("#character-form")}?.open && ${q("#character-name")}.value === "Temp"`);
    await set("#character-name", "Renamed", "input");
    await click("#character-form button[type=submit]");
    await waitFor(`!${q("#character-form")} && ${q("#character-name-title")}.textContent === "Renamed"`);

    await click("#edit-character");
    await waitFor(`${q("#character-form")}?.open`);
    const remove = `([...document.querySelectorAll("#character-form button")].find((b) => /delete/i.test(b.textContent)).click(), true)`;
    await view.evaluate(remove);
    await waitFor(
        `[...document.querySelectorAll("#character-form button")].some((b) => b.textContent === "Really delete?")`,
    );
    await view.evaluate(remove);
    await waitFor(`location.pathname === "/pathfinder/characters" && !${mainText("Renamed")}`);
});

test("someone else's character is not found", async () => {
    const other = await signUp(server.url);
    const id = await createCharacter({ name: "Private", classId: "class:wizard", level: 1, prepared: true });
    await logInView(view, server.url, other, `/pathfinder/characters/${id}`);
    await waitFor(`${q("#character-error")}?.textContent.includes("no such character")`);
});
