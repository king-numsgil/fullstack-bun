// The spell and feat pages in a browser, signed out (the rules are public): the lists, their
// URL state, paging, and entries opening over their list. The small codex, plus filler spells
// so a list needs a second page.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import { startServer } from "../server.ts";
import { fakeDiscord } from "./auth-helpers.ts";
import { smallCodex, spell } from "./rules-codex.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

const FILLERS = 60;
/** Spells in the test codex: the small codex's three, and the fillers. */
const SPELL_COUNT = 3 + FILLERS;

beforeAll(async () => {
    database = await createTestDatabase();
    const codex = smallCodex();
    for (let n = 1; n <= FILLERS; n++) {
        const number = String(n).padStart(2, "0");
        codex.spells.push(spell(`spell:filler-${number}`, `Filler ${number}`, { school: "divination" }));
    }
    expect(codex.spells.length).toBe(SPELL_COUNT);
    await importRules(database.db, buildRows(codex).rows);
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    view = new Bun.WebView();
    await view.navigate(new URL("/pathfinder/spells", server.url).href);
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
        "location.pathname + location.search + ': ' + (document.querySelector('main')?.textContent ?? '').slice(0, 300)",
    );
    throw new Error(`Timed out waiting for: ${script}; at ${page}`);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const click = (selector: string) => view.evaluate(`(${q(selector)}.click(), true)`);
const rows = (table: string) => `document.querySelectorAll("${table} tbody tr").length`;
const open = (path: string) => view.navigate(new URL(path, server.url).href);
const where = () => view.evaluate("location.pathname + location.search");

test("the spell list pages as it scrolls", async () => {
    await open("/pathfinder/spells");
    await waitFor(
        `${rows("#spells")} === 50 && document.querySelector("main [aria-live]").textContent === "Showing 50 of ${SPELL_COUNT} spells"`,
    );
    await view.evaluate("(window.scrollTo(0, document.body.scrollHeight), true)");
    await waitFor(`${rows("#spells")} === ${SPELL_COUNT}`);
});

test("the name search and the filters live in the URL", async () => {
    // At least the first page: a reload returns to where the last test scrolled, so more may come.
    await open("/pathfinder/spells");
    await waitFor(`${rows("#spells")} >= 50`);
    await view.evaluate(
        `(() => { const el = ${q("#spell-search")}; el.value = "gate"; el.dispatchEvent(new InputEvent("input", { bubbles: true })); return true; })()`,
    );
    await waitFor(`location.search === "?q=gate" && ${rows("#spells")} === 1`);

    // A school chip in the panel: the URL and the list follow, and the button counts it.
    await open("/pathfinder/spells");
    await click("#spell-filters-button");
    await waitFor(
        `${q("#spell-filters")}.open && [...document.querySelectorAll("#spell-filters [aria-label=School] button")].length > 0`,
    );
    await view.evaluate(
        `([...document.querySelectorAll("#spell-filters [aria-label=School] button")].find((b) => b.textContent === "Conjuration").click(), true)`,
    );
    await waitFor(`location.search === "?school=school%3Aconjuration" && ${rows("#spells")} === 1`);
    expect(await view.evaluate(`${q("#spell-filters-button")}.textContent`)).toContain("1");
    expect(await view.evaluate(`document.querySelector("#spells tbody a").textContent`)).toBe("Gate");
    // Beside the list, the filter shows by name, and removing it there needs no panel.
    await view.evaluate(`(${q("#spell-filters")}.close(), true)`);
    await waitFor(`${q("#active-filters")}?.textContent.includes("Conjuration")`);
    await click("#active-filters button");
    await waitFor(`location.search === "" && !${q("#active-filters")} && ${rows("#spells")} >= 50`);

    // A filtered URL opened as is: sorted by level, from the wizard's list; both filters show
    // beside the list.
    await open("/pathfinder/spells?class=class:wizard&level=3&sort=level");
    await waitFor(
        `document.querySelector("main [aria-live]").textContent.startsWith("Showing") && ${rows("#spells")} > 0`,
    );
    expect(await view.evaluate(`${q("#spells th[aria-sort]")}.textContent`)).toBe("Level");
    expect(await view.evaluate(`${q("[aria-label=Level] button[aria-pressed=true]")}?.textContent`)).toBe("3");
    // The levels' grid: the cantrips across the whole row, then 1 to 9 three to a row.
    await click("#spell-filters-button");
    await waitFor(`${q("#spell-filters")}.open`);
    expect(
        await view.evaluate(`(() => {
            const chips = [...document.querySelectorAll("[aria-label=Level] button")];
            const box = (chip) => chip.getBoundingClientRect();
            return [
                chips[0].textContent,
                Math.round(box(chips[0]).width) === Math.round(chips[0].parentElement.getBoundingClientRect().width),
                new Set(chips.slice(1).map((chip) => Math.round(box(chip).top))).size,
            ];
        })()`),
    ).toEqual(["Cantrips / Orisons (0)", true, 3]);
    await view.evaluate(`(${q("#spell-filters")}.close(), true)`);
    await waitFor(
        `[...document.querySelectorAll("#active-filters button")].map((b) => b.textContent.trim()).join("|") === "Level 3|Class: Wizard"`,
    );
});

test("a spell opens over the list and closing returns to it, filters kept", async () => {
    await open("/pathfinder/spells?q=fire");
    await waitFor(`${rows("#spells")} === 1`);
    await click("#spells tbody a");
    await waitFor(`${q("#spell")}?.open && ${q("#spell")}.textContent.includes("Fireball's text")`);
    expect(await where()).toBe("/pathfinder/spells/spell:fireball?q=fire");
    // The list stays under it, and does not scroll while it is open.
    expect(await view.evaluate(rows("#spells"))).toBe(1);
    expect(await view.evaluate("getComputedStyle(document.documentElement).overflow")).toBe("hidden");
    await view.evaluate(`(${q("#spell")}.close(), true)`);
    await waitFor(`!${q("#spell")} && location.pathname === "/pathfinder/spells"`);
    expect(await where()).toBe("/pathfinder/spells?q=fire");
});

test("a feat opened from a link leads to the feats around it; closing shows the list", async () => {
    await open("/pathfinder/feats/feat:weapon-focus");
    await waitFor(`${q("#feat")}?.open && ${q("#feat-title")}.textContent === "Weapon Focus"`);
    expect(await view.evaluate(`${q("#feat")}.textContent`)).toContain("Required by (1)");
    await view.evaluate(
        `([...document.querySelectorAll("#feat a")].find((a) => a.textContent.startsWith("Thunder and Fang")).click(), true)`,
    );
    await waitFor(`${q("#feat-title")}?.textContent === "Thunder and Fang"`);
    expect(await where()).toBe("/pathfinder/feats/feat:thunder-and-fang");
    await view.evaluate(`(${q("#feat")}.close(), true)`);
    await waitFor(`!${q("#feat")} && location.pathname === "/pathfinder/feats" && ${rows("#feats")} === 3`);
});

test("an entry that does not exist says so under its list", async () => {
    await open("/pathfinder/spells/spell:nothing");
    await waitFor(`${q("#spell-error")}?.textContent.includes("no such spell") && ${rows("#spells")} > 0`);
});
