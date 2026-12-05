// A small codex for the rules tests: one of everything, and the awkward cases the Worker's
// seed handled. Build a fresh one per use (`smallCodex()`) and change it freely.
import type { Codex, CodexFeat, CodexSpell, SpellGroup } from "@/server/rules/codex.ts";

export const source = { book: "Core Rulebook", page: 1, url: "https://aonprd.com/Source.aspx?ItemName=Core" };

export function spell(key: string, name: string, fields: Partial<CodexSpell> = {}): CodexSpell {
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

export function feat(key: string, name: string, fields: Partial<CodexFeat> = {}): CodexFeat {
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

export const group = (level: number, text: string, ...spells: [string, string][]): SpellGroup => ({
    level,
    text,
    spells: spells.map(([key, name]) => ({ key, name })),
});

/** A codex with one of everything, and the awkward cases the Worker's seed handled. */
export function smallCodex(): Codex {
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
