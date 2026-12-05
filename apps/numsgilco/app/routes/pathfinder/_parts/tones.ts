// Tag colors for spell schools and feat types, from the design system's four tones (the old
// app had Mantine's whole palette). Each tone is a literal recipe call: Panda only writes the
// CSS of variants it can read.
import { tag } from "@/styled-system/recipes";

const TONES = {
    accent: tag({ tone: "accent" }),
    gold: tag({ tone: "gold" }),
    rose: tag({ tone: "rose" }),
    sky: tag({ tone: "sky" }),
    muted: tag({ tone: "muted" }),
};
type Tone = keyof typeof TONES;

const SCHOOLS: Record<string, Tone> = {
    Abjuration: "sky",
    Conjuration: "accent",
    Divination: "gold",
    Enchantment: "rose",
    Evocation: "rose",
    Illusion: "sky",
    Necromancy: "muted",
    Transmutation: "accent",
    Universal: "gold",
};

const FEAT_TYPES: Record<string, Tone> = {
    General: "muted",
    Combat: "rose",
    Critical: "rose",
    Style: "gold",
    Teamwork: "sky",
    Metamagic: "sky",
    "Item Creation": "gold",
    Mythic: "rose",
    Story: "gold",
    Achievement: "gold",
    Racial: "accent",
};

/** A school's tag class. */
export const schoolTag = (school: string): string => TONES[SCHOOLS[school] ?? "accent"];

/** A feat type's tag class. */
export const featTypeTag = (type: string): string => TONES[FEAT_TYPES[type] ?? "accent"];
