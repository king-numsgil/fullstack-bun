// The rules procedures (app/routes/api/rules/), called over HTTP by a visitor: the rules are
// public. The data is the small codex (rules-codex.ts), with spell levels set apart so each
// filter shows.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { importRules } from "@/server/rules/import.ts";
import type { RuleLookups } from "@/server/rules/lookups.ts";
import { proseHtml } from "@/server/rules/prose.ts";
import { buildRows } from "@/server/rules/rows.ts";
import type { FeatDetail, FeatListItem } from "@/server/rules/feats.ts";
import type { SpellDetail, SpellListItem } from "@/server/rules/spells.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord } from "./auth-helpers.ts";
import { smallCodex } from "./rules-codex.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;

beforeAll(async () => {
    database = await createTestDatabase();
    const codex = smallCodex();
    for (const spell of codex.spells) {
        if (spell.key === "spell:gate") spell.levels = [{ class: "wizard", level: 9 }];
        if (spell.key === "spell:elemental-body-iv") spell.levels = [{ class: "wizard", level: 8 }];
    }
    await importRules(database.db, buildRows(codex).rows);
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

async function get<T>(key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, null, key, input);
    expect(response.status).toBe(200);
    return (await response.json()) as T;
}

const searchSpells = (input: object) => get<{ data: SpellListItem[]; total: number }>("rules.spells.search", input);
const names = (list: { name: string }[]) => list.map((entry) => entry.name);

test("the lookups list what the filters offer", async () => {
    const lookups = await get<RuleLookups>("rules.lookups");
    expect(lookups.classes).toEqual([
        { id: "class:summoner-unchained", name: "Summoner (Unchained)" },
        { id: "class:wizard", name: "Wizard" },
    ]);
    expect(lookups.domains).toEqual([
        { id: "domain:air", name: "Air", subdomains: [{ id: "subdomain:cloud", name: "Cloud" }] },
    ]);
    expect(names(lookups.bloodlines)).toEqual(["Arcane", "Arcane (Bloodrager)"]);
    expect(lookups.descriptors).toEqual(["curse", "fire", "mind-affecting"]);
    expect(lookups.featTypes).toEqual(["Combat", "Mythic"]);
    expect(lookups.counts).toEqual({ spells: 3, feats: 3 });
});

test("spell search: by name, school, subschool, descriptor, with paging", async () => {
    const all = await searchSpells({});
    expect(names(all.data)).toEqual(["Elemental Body IV", "Fireball", "Gate"]);
    expect(all.total).toBe(3);
    // No source chosen: the lowest level from any source (Fireball is a bloodrager's 2nd).
    expect(all.data.map((spell) => spell.level)).toEqual([8, 2, 1]);
    expect(all.data[2]).toMatchObject({ school: "Conjuration", subschool: "Calling, Creation" });

    expect(names((await searchSpells({ name: "FIRE" })).data)).toEqual(["Fireball"]);
    expect((await searchSpells({ name: "%" })).total).toBe(0);
    expect(names((await searchSpells({ schools: ["school:conjuration"] })).data)).toEqual(["Gate"]);
    expect(names((await searchSpells({ subschools: ["subschool:calling"] })).data)).toEqual(["Gate"]);
    expect(names((await searchSpells({ descriptors: ["mind-affecting", "cold"] })).data)).toEqual(["Gate"]);

    const page = await searchSpells({ limit: 1, offset: 1 });
    expect(names(page.data)).toEqual(["Fireball"]);
    expect(page.total).toBe(3);
});

test("spell search: sources are OR'd, levels apply to them, class levels become spell levels", async () => {
    expect(names((await searchSpells({ class: ["class:summoner-unchained"] })).data)).toEqual(["Fireball"]);
    const either = await searchSpells({ class: ["class:summoner-unchained"], domain: ["domain:air"], sort: "level" });
    expect(either.data.map((spell) => [spell.name, spell.level])).toEqual([
        ["Fireball", 3],
        ["Elemental Body IV", 8],
    ]);

    // Levels alone: from any source. Gate is wizard 9, the Cloud subdomain's 9, Dream's 1.
    expect(names((await searchSpells({ levels: [9] })).data)).toEqual(["Gate"]);
    expect(names((await searchSpells({ levels: [1] })).data)).toEqual(["Gate"]);
    expect(names((await searchSpells({ levels: [1], class: ["class:wizard"] })).data)).toEqual([]);

    // Fireball: sorcerer bloodline at class level 7 (spell level 3), bloodrager at 10 (2),
    // patron at 6 (3), mystery at 6 and 8 (3 and 4).
    const bloodrager = { bloodline: ["bloodrager-bloodline:arcane"] };
    expect((await searchSpells({ ...bloodrager, levels: [2] })).total).toBe(1);
    expect((await searchSpells({ ...bloodrager, levels: [3] })).total).toBe(0);
    expect((await searchSpells({ bloodline: ["bloodline:arcane"], levels: [3] })).total).toBe(1);
    expect((await searchSpells({ patron: ["patron:elements"], levels: [3] })).total).toBe(1);
    expect((await searchSpells({ mystery: ["mystery:flame"], levels: [4] })).total).toBe(1);
    expect((await searchSpells({ discipline: ["psychic-discipline:dream"], levels: [1] })).total).toBe(1);
});

test("a spell's detail lists every list it is on, with spell and class levels", async () => {
    const fireball = await get<SpellDetail>("rules.spells.get", { id: "spell:fireball" });
    expect(fireball).toMatchObject({
        name: "Fireball",
        school: { id: "school:evocation", name: "Evocation" },
        shapeable: true,
        components: { verbal: true, somatic: true, text: "V, S" },
        extra: [{ label: "Note", value: "| a | b |" }],
    });
    expect(fireball.classes.map((entry) => [entry.name, entry.level])).toEqual([
        ["Summoner (Unchained)", 3],
        ["Wizard", 3],
    ]);
    expect(fireball.bloodlines.map((entry) => [entry.name, entry.level, entry.classLevel])).toEqual([
        ["Arcane", 3, 7],
        ["Arcane (Bloodrager)", 2, 10],
    ]);
    expect(fireball.mysteries.map((entry) => [entry.level, entry.classLevel])).toEqual([
        [3, 6],
        [4, 8],
    ]);

    const body = await get<SpellDetail>("rules.spells.get", { id: "spell:elemental-body-iv" });
    expect(body.domains).toEqual([{ id: "domain:air", name: "Air", level: 8, note: "air only" }]);
    const gate = await get<SpellDetail>("rules.spells.get", { id: "spell:gate" });
    expect(gate.deity).toEqual({ id: "deity:abadar", name: "Abadar" });
    expect(gate.disciplines).toEqual([
        { id: "psychic-discipline:dream", name: "Dream", level: 1, classLevel: 1, note: null },
    ]);

    const missing = await call(server.url, null, "rules.spells.get", { id: "spell:nothing" });
    expect(missing.status).toBe(404);
});

test("feat search and detail: types, prerequisites both ways", async () => {
    const search = (input: object) => get<{ data: FeatListItem[]; total: number }>("rules.feats.search", input);
    expect(names((await search({})).data)).toEqual(["Mythic Only", "Thunder and Fang", "Weapon Focus"]);
    expect(names((await search({ types: ["Mythic"] })).data)).toEqual(["Mythic Only"]);
    expect(names((await search({ maxBab: 3 })).data)).toEqual(["Mythic Only", "Weapon Focus"]);
    expect(names((await search({ name: "focus" })).data)).toEqual(["Weapon Focus"]);

    const thunder = await get<FeatDetail>("rules.feats.get", { id: "feat:thunder-and-fang" });
    expect(thunder.minBab).toBe(4);
    expect(thunder.requires).toEqual([
        { id: "feat:weapon-focus", name: "Weapon Focus", types: ["Combat"], note: "earth breaker, klar" },
    ]);
    const focus = await get<FeatDetail>("rules.feats.get", { id: "feat:weapon-focus" });
    expect(focus.multiples).toBe(true);
    expect(focus.requiredBy).toEqual([{ id: "feat:thunder-and-fang", name: "Thunder and Fang", types: ["Combat"] }]);

    expect((await call(server.url, null, "rules.feats.get", { id: "feat:nothing" })).status).toBe(404);
});

test("the rules' Markdown becomes HTML: line breaks kept, raw HTML shown as text, only web links", () => {
    expect(proseHtml("A *fireball* spell.\nNext line.")).toBe("<p>A <em>fireball</em> spell.<br />\nNext line.</p>\n");
    expect(proseHtml("<script>alert(1)</script> and <b>bold</b>")).not.toContain("<script>");
    expect(proseHtml("<b>bold</b>")).toContain("&lt;b&gt;");
    expect(proseHtml("[AoN](https://aonprd.com/x)")).toContain(
        'href="https://aonprd.com/x" target="_blank" rel="noreferrer"',
    );
    expect(proseHtml("[bad](javascript:alert(1))")).not.toContain("href");
    expect(proseHtml("| a | b |\n| - | - |\n| 1 | 2 |")).toContain("<table>");
});

test("details carry their text as HTML sections, in reading order", async () => {
    const fireball = await get<SpellDetail>("rules.spells.get", { id: "spell:fireball" });
    expect(fireball.prose[0]).toEqual({ label: null, html: expect.stringContaining("Fireball") });
    const focus = await get<FeatDetail>("rules.feats.get", { id: "feat:weapon-focus" });
    expect(focus.prose.map((section) => section.label)).toEqual(["Benefit", "Special"]);
    expect(focus.prose[1]?.html).toContain("multiple times");
});

test("bad input is refused", async () => {
    expect((await call(server.url, null, "rules.spells.search", { levels: [10] })).status).toBe(400);
    expect((await call(server.url, null, "rules.feats.search", { limit: 500 })).status).toBe(400);
});
