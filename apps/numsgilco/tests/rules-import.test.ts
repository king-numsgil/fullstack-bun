// The rules import (server/rules/), on a small codex (rules-codex.ts) and in a throwaway database:
// what each table gets, that a re-import keeps ids and only touches what changed, and the real
// codex's rows against the migration's constraints.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import type { Codex } from "@/server/rules/codex.ts";
import { importRules, type TableReport } from "@/server/rules/import.ts";
import { buildRows, expandGroup } from "@/server/rules/rows.ts";
import { feat, group, smallCodex, source, spell } from "./rules-codex.ts";

let database: TestDatabase;

beforeAll(async () => {
    database = await createTestDatabase();
});

afterAll(async () => {
    await database.drop();
});

const counts = (reports: TableReport[]) =>
    Object.fromEntries(reports.map(({ table, added, changed, removed }) => [table, [added, changed, removed]]));

test("a spell list entry grants the spells it names, the rest is its note", () => {
    expect(expandGroup(group(8, "elemental body IV (air only)", ["spell:e", "Elemental Body IV"]))).toEqual([
        { key: "spell:e", note: "air only" },
    ]);
    expect(
        expandGroup(
            group(
                9,
                "overwhelming presence. If you are evil, replace holy aura with unholy aura",
                ["spell:o", "Overwhelming Presence"],
                ["spell:h", "Holy Aura"],
                ["spell:u", "Unholy Aura"],
            ),
        ),
    ).toEqual([{ key: "spell:o", note: "If you are evil, replace holy aura with unholy aura" }]);
});

test("building the rows checks keys: a duplicate throws, a dangling reference is left out with a warning", () => {
    const codex = smallCodex();
    const { warnings } = buildRows(codex);
    expect(warnings).toEqual(['Domain Air: deity "Nobody" (no key) not found']);

    codex.feats.push(feat("feat:weapon-focus", "Weapon Focus again"));
    expect(() => buildRows(codex)).toThrow("Duplicate feat key: feat:weapon-focus");
});

test("an import fills every table, ids are codex keys", async () => {
    const db = database.db;
    const { rows } = buildRows(smallCodex());
    const reports = counts(await importRules(db, rows));
    expect(reports.spells).toEqual([3, 0, 0]);
    expect(reports.feats).toEqual([3, 0, 0]);
    expect(reports.mystery_spells).toEqual([2, 0, 0]);

    const [fireball] = await db<{ sources: unknown; descriptors: string[]; extra: unknown; shapeable: boolean }[]>`
        select sources, descriptors, extra, shapeable from spells where id = 'spell:fireball'`;
    expect(fireball).toEqual({
        sources: [source],
        descriptors: ["fire"],
        extra: [{ label: "Note", value: "| a | b |" }],
        shapeable: true,
    });

    const [gate] = await db<
        { descriptors: string[]; dismissible: boolean; component_cost: number; deity_id: string }[]
    >`
        select descriptors, dismissible, component_cost, deity_id from spells where id = 'spell:gate'`;
    expect(gate).toEqual({
        descriptors: ["mind-affecting", "curse"],
        dismissible: true,
        component_cost: 0.5,
        deity_id: "deity:abadar",
    });
    const subschools = await db<{ subschool_id: string }[]>`
        select subschool_id from spell_subschools where spell_id = 'spell:gate' order by 1`;
    expect(subschools.map((row) => row.subschool_id)).toEqual(["subschool:calling", "subschool:creation"]);

    const classes = await db<{ id: string; name: string }[]>`select id, name from classes order by id`;
    expect([...classes]).toEqual([
        { id: "class:summoner-unchained", name: "Summoner (Unchained)" },
        { id: "class:wizard", name: "Wizard" },
    ]);

    const [airOnly] = await db<{ level: number; note: string }[]>`
        select level, note from domain_spells where spell_id = 'spell:elemental-body-iv'`;
    expect(airOnly).toEqual({ level: 8, note: "air only" });

    const bloodlines = await db<{ id: string; name: string; bloodrager: boolean }[]>`
        select id, name, bloodrager from bloodlines order by id`;
    expect([...bloodlines]).toEqual([
        { id: "bloodline:arcane", name: "Arcane", bloodrager: false },
        { id: "bloodrager-bloodline:arcane", name: "Arcane (Bloodrager)", bloodrager: true },
    ]);

    const [thunder] = await db<{ min_bab: number; min_caster_level: number | null; types: string[] }[]>`
        select min_bab, min_caster_level, types from feats where id = 'feat:thunder-and-fang'`;
    // Only required prerequisites count: "BAB +3 or caster level 5th" is one of two.
    expect(thunder).toEqual({ min_bab: 4, min_caster_level: null, types: ["Combat"] });
    const prerequisites = await db<{ required_feat_id: string; note: string }[]>`
        select required_feat_id, note from feat_prerequisites where feat_id = 'feat:thunder-and-fang'`;
    expect([...prerequisites]).toEqual([{ required_feat_id: "feat:weapon-focus", note: "earth breaker, klar" }]);

    const feats = await db<{ id: string; types: string[]; multiples: boolean }[]>`
        select id, types, multiples from feats where id in ('feat:weapon-focus', 'feat:mythic-only') order by id`;
    expect([...feats]).toEqual([
        { id: "feat:mythic-only", types: ["Mythic"], multiples: false },
        { id: "feat:weapon-focus", types: ["Combat"], multiples: true },
    ]);
});

test("a re-import changes only what changed, keeps the ids, removes what left the codex", async () => {
    const db = database.db;
    const same = counts(await importRules(db, buildRows(smallCodex()).rows));
    for (const table of ["spells", "feats", "deities", "classes", "domains", "bloodlines"]) {
        expect(same[table]).toEqual([0, 0, 0]);
    }

    const codex = smallCodex();
    const fireball = codex.spells[0];
    if (!fireball) throw new Error("No fireball");
    fireball.description = "A better text.";
    codex.spells.push(spell("spell:magic-missile", "Magic Missile", { levels: [{ class: "wizard", level: 1 }] }));
    codex.feats = codex.feats.filter((entry) => entry.key !== "feat:weapon-focus");
    const thunder = codex.feats.find((entry) => entry.key === "feat:thunder-and-fang");
    if (!thunder) throw new Error("No Thunder and Fang");
    thunder.prerequisites = null;

    const changed = counts(await importRules(db, buildRows(codex).rows));
    expect(changed.spells).toEqual([1, 1, 0]);
    expect(changed.feats).toEqual([0, 1, 1]);

    const [row] = await db<{ description: string }[]>`select description from spells where id = 'spell:fireball'`;
    expect(row?.description).toBe("A better text.");
    expect(await db`select 1 from feats where id = 'feat:weapon-focus'`).toHaveLength(0);
    expect(await db`select 1 from feat_prerequisites`).toHaveLength(0);
    expect(await db`select 1 from spell_classes where spell_id = 'spell:magic-missile'`).toHaveLength(1);
});

test("the real codex fits the tables", async () => {
    const codex = (await Bun.file(`${import.meta.dir}/../data/codex.json`).json()) as Codex;
    const { rows } = buildRows(codex);
    const reports = counts(await importRules(database.db, rows));
    expect(reports.spells?.[0]).toBeGreaterThan(3000);
    expect(reports.feats?.[0]).toBeGreaterThan(3000);
    // Entries of the small codex that the real one lacks are gone.
    const [{ count } = { count: -1 }] = await database.db<{ count: number }[]>`select count(*)::int from spells`;
    expect(count).toBe(rows.spells.length);
}, 60_000);
