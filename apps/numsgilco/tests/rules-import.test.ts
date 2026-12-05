// The rules import (server/rules/), on a small codex made here and in a throwaway database:
// what each table gets, that a re-import keeps ids and only touches what changed, and the real
// codex's rows against the migration's constraints.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import type { Codex, CodexFeat, CodexSpell, SpellGroup } from "@/server/rules/codex.ts";
import { importRules, type TableReport } from "@/server/rules/import.ts";
import { buildRows, expandGroup } from "@/server/rules/rows.ts";

let database: TestDatabase;

beforeAll(async () => {
    database = await createTestDatabase();
});

afterAll(async () => {
    await database.drop();
});

const source = { book: "Core Rulebook", page: 1, url: "https://aonprd.com/Source.aspx?ItemName=Core" };

function spell(key: string, name: string, fields: Partial<CodexSpell> = {}): CodexSpell {
    return {
        key,
        name,
        url: `https://aonprd.com/SpellDisplay.aspx?ItemName=${name}`,
        pfsLegal: true,
        sources: [source],
        school: "evocation",
        subschools: [],
        descriptors: [],
        levels: [{ class: "wizard", level: 3 }],
        deity: null,
        castingTime: "1 standard action",
        components: {
            verbal: true,
            somatic: true,
            material: false,
            focus: false,
            divineFocus: false,
            raw: "V, S",
            materialCostGp: null,
        },
        range: "long",
        area: null,
        effect: null,
        target: null,
        duration: "instantaneous",
        savingThrow: null,
        spellResistance: "yes",
        otherFields: [],
        description: `${name}'s text.`,
        mythic: null,
        restriction: null,
        ...fields,
    };
}

function feat(key: string, name: string, fields: Partial<CodexFeat> = {}): CodexFeat {
    return {
        key,
        name,
        url: `https://aonprd.com/FeatDisplay.aspx?ItemName=${name}`,
        pfsLegal: true,
        types: ["Combat"],
        flavor: "Flavor.",
        prerequisitesText: null,
        prerequisites: null,
        benefit: "Benefit.",
        normal: null,
        special: null,
        otherFields: [],
        sources: [source],
        goal: null,
        completionBenefit: null,
        combatTrick: null,
        mythic: null,
        mythicOnly: false,
        ...fields,
    };
}

const group = (level: number, text: string, ...spells: [string, string][]): SpellGroup => ({
    level,
    text,
    spells: spells.map(([key, name]) => ({ key, name })),
});

/** A codex with one of everything, and the awkward cases the Worker's seed handled. */
function smallCodex(): Codex {
    return {
        generatedAt: "2026-12-04T00:00:00.000Z",
        spells: [
            spell("spell:fireball", "Fireball", {
                descriptors: ["fire"],
                levels: [
                    { class: "wizard", level: 3 },
                    { class: "summoner (unchained)", level: 3 },
                ],
                area: "20-ft.-radius spread (S)",
                otherFields: [{ label: "", value: "| a | b |" }],
            }),
            spell("spell:gate", "Gate", {
                school: "conjuration",
                subschools: ["creation", "calling", "curse"],
                descriptors: ["mindaffecting"],
                duration: "1 round/level (D)",
                deity: { name: "Abadar", key: "deity:abadar" },
                components: {
                    verbal: true,
                    somatic: true,
                    material: true,
                    focus: false,
                    divineFocus: false,
                    raw: "V, S, M (5 sp of dust)",
                    materialCostGp: 0.5,
                },
            }),
            spell("spell:elemental-body-iv", "Elemental Body IV", { school: "transmutation" }),
        ],
        deities: [
            {
                key: "deity:abadar",
                name: "Abadar",
                pfsLegal: true,
                pantheon: "Core",
                alignment: "LN",
                areasOfConcern: ["cities", "law"],
                favoredWeapon: "light crossbow",
            },
        ],
        domains: [
            {
                key: "domain:air",
                name: "Air",
                deities: [
                    { name: "Abadar", key: "deity:abadar" },
                    { name: "Nobody", key: null },
                ],
                subdomains: [{ name: "Cloud", key: "subdomain:cloud" }],
                spells: [
                    group(3, "fireball", ["spell:fireball", "Fireball"]),
                    group(8, "elemental body IV (air only)", ["spell:elemental-body-iv", "Elemental Body IV"]),
                ],
            },
        ],
        subdomains: [
            {
                key: "subdomain:cloud",
                name: "Cloud",
                deities: [],
                replacementSpells: [group(9, "gate", ["spell:gate", "Gate"])],
            },
        ],
        bloodlines: [
            {
                key: "bloodline:arcane",
                name: "Arcane",
                bonusSpells: [group(7, "fireball", ["spell:fireball", "Fireball"])],
            },
        ],
        bloodragerBloodlines: [
            {
                key: "bloodrager-bloodline:arcane",
                name: "Arcane",
                bonusSpells: [group(10, "fireball", ["spell:fireball", "Fireball"])],
            },
        ],
        mysteries: [
            {
                key: "mystery:flame",
                name: "Flame",
                deities: [{ name: "Abadar", key: "deity:abadar" }],
                // The same spell at two class levels: two rows.
                bonusSpells: [
                    group(6, "fireball", ["spell:fireball", "Fireball"]),
                    group(8, "fireball", ["spell:fireball", "Fireball"]),
                ],
            },
        ],
        psychicDisciplines: [
            { key: "psychic-discipline:dream", name: "Dream", bonusSpells: [group(1, "gate", ["spell:gate", "Gate"])] },
        ],
        patrons: [
            {
                key: "patron:elements",
                name: "Elements",
                spells: [group(6, "fireball", ["spell:fireball", "Fireball"])],
            },
        ],
        feats: [
            feat("feat:weapon-focus", "Weapon Focus", { special: "You can gain this feat multiple times." }),
            feat("feat:thunder-and-fang", "Thunder and Fang", {
                prerequisitesText: "Weapon Focus (earth breaker), Weapon Focus (klar), BAB +3 or caster level 5th",
                prerequisites: [
                    {
                        text: "Weapon Focus (earth breaker)",
                        anyOf: [
                            {
                                type: "feat",
                                text: "Weapon Focus",
                                name: "Weapon Focus",
                                value: null,
                                detail: "(earth breaker)",
                                key: "feat:weapon-focus",
                            },
                        ],
                    },
                    {
                        text: "Weapon Focus (klar)",
                        anyOf: [
                            {
                                type: "feat",
                                text: "Weapon Focus",
                                name: "Weapon Focus",
                                value: null,
                                detail: "(klar)",
                                key: "feat:weapon-focus",
                            },
                        ],
                    },
                    {
                        text: "base attack bonus +4",
                        anyOf: [
                            { type: "baseAttackBonus", text: "BAB +4", name: null, value: 4, detail: null, key: null },
                        ],
                    },
                    {
                        text: "BAB +3 or caster level 5th",
                        anyOf: [
                            { type: "baseAttackBonus", text: "BAB +3", name: null, value: 3, detail: null, key: null },
                            { type: "casterLevel", text: "CL 5th", name: null, value: 5, detail: null, key: null },
                        ],
                    },
                ],
            }),
            feat("feat:mythic-only", "Mythic Only", { types: [], mythicOnly: true }),
        ],
    };
}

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
