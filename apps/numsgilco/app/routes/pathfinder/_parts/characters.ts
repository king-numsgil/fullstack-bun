// What the spellbook pages share: spell levels, labels, and the level a character casts a spell
// at. Ported from the old app's `characterState.ts`.
import type { SourceType } from "@/server/rules/character-sources.ts";
import type { CharacterDetail } from "@/server/rules/characters.ts";
import type { SpellDetail } from "@/server/rules/spells.ts";

export const SPELL_LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
    domain: "Domain",
    subdomain: "Subdomain",
    bloodline: "Bloodline",
    patron: "Patron",
    mystery: "Mystery",
    discipline: "Discipline",
};

/** "Fire domain", "Shadow subdomain (Darkness)". */
export const sourceLabel = (name: string, type: SourceType, domainName?: string | null): string =>
    `${name} ${type}${domainName ? ` (${domainName})` : ""}`;

export const levelLabel = (level: number): string => (level === 0 ? "Cantrips" : `Level ${level}`);

/** Classes that cast spontaneously from spells known; every other class prepares. */
const SPONTANEOUS = new Set([
    "Bard",
    "Bloodrager",
    "Hunter",
    "Inquisitor",
    "Medium",
    "Mesmerist",
    "Occultist",
    "Oracle",
    "Psychic",
    "Skald",
    "Sorcerer",
    "Spiritualist",
    "Summoner",
    "Summoner (Unchained)",
]);

export const isSpontaneousClass = (className: string): boolean => SPONTANEOUS.has(className);

/** Levels worth showing: the character has slots there, or spells. */
export const levelsInUse = (character: CharacterDetail): number[] =>
    SPELL_LEVELS.filter(
        (level) =>
            (character.slots[level] ?? 0) > 0 ||
            character.spells.some((spell) => spell.level === level) ||
            character.preparedSpells.some((prepared) => prepared.level === level),
    );

/**
 * The level a character casts a spell at: its level on the character's class list, else the
 * lowest it has anywhere (a domain, a bloodline...).
 */
export function spellLevelFor(spell: SpellDetail, classId: string): number {
    const own = spell.classes.find((entry) => entry.id === classId);
    if (own) return own.level;
    const levels = [
        ...spell.classes,
        ...spell.domains,
        ...spell.subdomains,
        ...spell.bloodlines,
        ...spell.patrons,
        ...spell.mysteries,
        ...spell.disciplines,
    ].map((entry) => entry.level);
    return levels.length > 0 ? Math.min(...levels) : 0;
}

/** An error's message for the page. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong");
