// Tag colors for spell schools and feat types. The design system has four tones; schools need
// nine that differ, so a few colors of their own join them here, each with a dark and a light
// value like the design system's. Each class is a literal call: Panda only writes the CSS it can
// read. A color class goes after the tag's: utilities win over recipes.
import { css } from "@/styled-system/css";
import { tag } from "@/styled-system/recipes";

const TONES = {
    accent: tag({ tone: "accent" }),
    gold: tag({ tone: "gold" }),
    rose: tag({ tone: "rose" }),
    sky: tag({ tone: "sky" }),
    muted: tag({ tone: "muted" }),
    // Redder than `danger` (a salmon), which sat too close to the orange.
    red: `${tag()} ${css({ color: "[#ff5252]", _light: { color: "[#b3261e]" } })}`,
    parchment: `${tag()} ${css({ color: "fg" })}`,
    orange: `${tag()} ${css({ color: "[#ff9d3d]", _light: { color: "[#b35600]" } })}`,
    periwinkle: `${tag()} ${css({ color: "[#8f9cff]", _light: { color: "[#3c4bc0]" } })}`,
    violet: `${tag()} ${css({ color: "[#bd8ff0]", _light: { color: "[#6a3aa8]" } })}`,
};
type Tone = keyof typeof TONES;

/** One color per school, after what it does: fire is red, wards are sky, charms are rose... */
const SCHOOLS: Record<string, Tone> = {
    Abjuration: "sky",
    Conjuration: "accent",
    Divination: "gold",
    Enchantment: "rose",
    Evocation: "red",
    Illusion: "periwinkle",
    Necromancy: "violet",
    Transmutation: "orange",
    Universal: "parchment",
};

/** Too many types (about forty) for a color each: a color per family. Unlisted ones are green. */
const FEAT_FAMILIES: [Tone, string[]][] = [
    ["red", ["Combat", "Weapon Mastery"]],
    ["orange", ["Critical", "Called Shot", "Targeting", "Trick", "Grit", "Panache", "Stare"]],
    ["gold", ["Style", "Armor Style", "Shield Style", "Combination", "Meditation", "Achievement", "Hero Point"]],
    ["sky", ["Teamwork", "Armor Mastery", "Shield Mastery"]],
    ["violet", ["Metamagic", "Blood Hex", "Conduit", "Coven", "Esoteric", "Familiar", "Words of Power"]],
    ["periwinkle", ["Item Creation", "Item Mastery"]],
    ["rose", ["Faction", "Betrayal", "Alignment", "Damnation", "Performance"]],
    ["parchment", ["Story", "Origin"]],
    ["muted", ["General"]],
];
const FEAT_TYPES = new Map(FEAT_FAMILIES.flatMap(([tone, types]) => types.map((type) => [type, tone] as const)));

/** A school's tag class. */
export const schoolTag = (school: string): string => TONES[SCHOOLS[school] ?? "accent"];

/** A feat type's tag class. */
export const featTypeTag = (type: string): string => TONES[FEAT_TYPES.get(type) ?? "accent"];
