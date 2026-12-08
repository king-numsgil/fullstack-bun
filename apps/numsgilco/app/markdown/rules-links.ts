// Links from notes to the Pathfinder rules: [[spell:Fireball]], [[feat:Power Attack|PA]], and
// ![[spell:Fireball]] to show the entry itself. Note titles cannot contain `:`, so a target with
// one is never a note. Shared by the server (rendering) and the editor (chips, completion).

export const RULES_KINDS = ["spell", "feat"] as const;
export type RulesKind = (typeof RULES_KINDS)[number];

/** What a rules link names: its kind, and the entry as written (a name, or its key without the kind). */
export interface RulesTarget {
    kind: RulesKind;
    name: string;
}

/** Whether a link's target names the rules rather than a note (whatever comes after its `:`). */
export const isRulesTarget = (target: string): boolean => target.includes(":");

/** `spell:Fireball` as a rules target; null for a note's title, or a kind the rules do not have. */
export function rulesTarget(target: string): RulesTarget | null {
    const colon = target.indexOf(":");
    if (colon === -1) return null;
    const kind = target.slice(0, colon).trim().toLowerCase();
    const name = target.slice(colon + 1).trim();
    const known = RULES_KINDS.find((k) => k === kind);
    return known && name !== "" ? { kind: known, name } : null;
}

/**
 * How an entry is looked up: its key (`spell:fireball`) or its name, both lowercased. Keys are
 * the codex's, not the name slugified (`spell:abadars-truthtelling`), so both are tried.
 */
export const rulesLookup = (target: RulesTarget): string => `${target.kind}:${target.name.toLowerCase()}`;

/** An entry's page. */
export const rulesHref = (kind: RulesKind, id: string): string => `/pathfinder/${kind}s/${id}`;
