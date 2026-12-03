// Callout types, as Obsidian names them (aliases included), and the tone each one is drawn
// in. Shared by the server's renderer and the editor, so a callout looks the same in both.
// An unknown type is drawn like a note.

export type CalloutTone = "sky" | "accent" | "gold" | "danger" | "rose" | "muted";

const TONES: Record<string, CalloutTone> = {
    note: "sky",
    info: "sky",
    todo: "sky",
    abstract: "rose",
    summary: "rose",
    tldr: "rose",
    example: "rose",
    tip: "accent",
    hint: "accent",
    important: "accent",
    success: "accent",
    check: "accent",
    done: "accent",
    question: "gold",
    help: "gold",
    faq: "gold",
    warning: "gold",
    caution: "gold",
    attention: "gold",
    failure: "danger",
    fail: "danger",
    missing: "danger",
    danger: "danger",
    error: "danger",
    bug: "danger",
    quote: "muted",
    cite: "muted",
};

/** Every type with a tone of its own, for the editor to suggest. */
export const CALLOUT_TYPES: readonly string[] = Object.keys(TONES);

export function calloutTone(type: string): CalloutTone {
    return TONES[type.toLowerCase()] ?? "sky";
}

/** The title a callout gets when its first line has none: its type, capitalized (as Obsidian does). */
export function calloutTitle(type: string): string {
    return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}
