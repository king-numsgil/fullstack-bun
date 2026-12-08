// The rules entries a note links to ([[spell:Fireball]]) or embeds (![[spell:Fireball]]), loaded
// before it renders (server/render.ts): links need an entry's id and name, embeds its whole text,
// as HTML for the page (`card`) and as Markdown for the MCP's render_note (`markdown`).
import type { SQL } from "bun";
import { rulesHref, rulesLookup, type RulesKind } from "@/app/markdown/rules-links.ts";
import { escapeHtml } from "../blocks/types.ts";
import { embeddedRules, linkedRules } from "../markdown.ts";
import { featText, feats, type FeatDetail } from "./feats.ts";
import { spells, spellText, type SpellDetail } from "./spells.ts";

/** How many entries one body embeds in full; past that, embeds show as links. */
const MAX_EMBEDS = 20;

export interface RulesEntry {
    kind: RulesKind;
    id: string;
    name: string;
    /** The entry as HTML, for an embed alone on its line; null when not embedded (or past MAX_EMBEDS). */
    card: string | null;
    /** The same as Markdown, for render_note; null like `card`. */
    markdown: string | null;
}

/** By `rulesLookup`: an entry is found by its key and by its name. */
export type RulesEntries = ReadonlyMap<string, RulesEntry>;

const TABLES = { spell: "spells", feat: "feats" } as const satisfies Record<RulesKind, string>;

/** The entries `body` links to or embeds; those it names that do not exist are missing. */
export async function loadRulesEntries(db: SQL, body: string): Promise<RulesEntries> {
    // Cheap test first: no colon in a link, no rules.
    if (!body.includes(":")) return new Map();
    const targets = linkedRules(body);
    if (targets.length === 0) return new Map();

    const found = new Map<string, RulesEntry>();
    await Promise.all(
        Object.entries(TABLES).map(async ([kind, table]) => {
            const wanted = targets.filter((target) => target.kind === kind).map(rulesLookup);
            if (wanted.length === 0) return;
            const names = wanted.map((lookup) => lookup.slice(kind.length + 1));
            const rows = await db<{ id: string; name: string }[]>`
                select id, name from ${db(table)}
                where lower(id) = any(${db.array(wanted, "TEXT")}) or lower(name) = any(${db.array(names, "TEXT")})`;
            for (const row of rows) {
                const entry: RulesEntry = {
                    kind: kind as RulesKind,
                    id: row.id,
                    name: row.name,
                    card: null,
                    markdown: null,
                };
                found.set(row.id.toLowerCase(), entry);
                found.set(rulesLookup({ kind: kind as RulesKind, name: row.name }), entry);
            }
        }),
    );

    const embeds = [...new Set(embeddedRules(body).flatMap((lookup) => found.get(lookup) ?? []))].slice(0, MAX_EMBEDS);
    await Promise.all(
        embeds.map(async (entry) => {
            if (entry.kind === "spell") {
                const spell = await spells.get(db, entry.id);
                entry.card = spellCard(spell);
                entry.markdown = spellMarkdown(spell);
            } else {
                const feat = await feats.get(db, entry.id);
                entry.card = featCard(feat);
                entry.markdown = featMarkdown(feat);
            }
        }),
    );
    return found;
}

// ---------------------------------------------------------------------------------------
// The entry itself. HTML for the page (note-body.tsx styles `.rules-embed`), Markdown for the
// MCP; the same facts in the same order, as the entry's page shows them.

type Fact = [label: string, value: string | null];

/** "Evocation (fire) [fire, light]": a spell's school, subschools and descriptors. */
function spellKind(spell: SpellDetail): string {
    const school = spell.school
        ? `${spell.school.name}${spell.subschools.length > 0 ? ` (${spell.subschools.map((s) => s.name).join(", ")})` : ""}`
        : "";
    const descriptors = spell.descriptors.length > 0 ? ` [${spell.descriptors.join(", ")}]` : "";
    return `${school}${descriptors}`.trim();
}

/** "Sorcerer 3, Wizard 3, Fire 3 (domain)": the lists a spell is on, classes first. */
function spellLevels(spell: SpellDetail): string | null {
    const lists = [
        ...spell.classes.map((entry) => `${entry.name} ${entry.level}`),
        ...spell.domains.map((entry) => `${entry.name} ${entry.level} (domain)`),
        ...spell.subdomains.map((entry) => `${entry.name} ${entry.level} (subdomain)`),
        ...spell.bloodlines.map((entry) => `${entry.name} ${entry.level} (bloodline)`),
        ...spell.patrons.map((entry) => `${entry.name} ${entry.level} (patron)`),
        ...spell.mysteries.map((entry) => `${entry.name} ${entry.level} (mystery)`),
        ...spell.disciplines.map((entry) => `${entry.name} ${entry.level} (discipline)`),
    ];
    return lists.length > 0 ? lists.join(", ") : null;
}

function spellFacts(spell: SpellDetail): Fact[] {
    return [
        ["Level", spellLevels(spell)],
        ["Casting time", spell.castingTime],
        ["Components", spell.components.text || null],
        ["Range", spell.range],
        ["Area", spell.area],
        ["Effect", spell.effect],
        ["Targets", spell.targets],
        ["Duration", spell.duration],
        ["Saving throw", spell.savingThrow],
        ["Spell resistance", spell.spellResistance],
    ];
}

function card(
    kind: RulesKind,
    id: string,
    name: string,
    meta: string,
    facts: Fact[],
    prose: { label: string | null; html: string }[],
    source: string,
): string {
    const shown = facts.filter((fact): fact is [string, string] => fact[1] !== null && fact[1].trim() !== "");
    const factList =
        shown.length > 0
            ? `<dl class="rules-embed-facts">${shown
                  .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
                  .join("")}</dl>`
            : "";
    const text = prose
        .map(
            (section) =>
                `${section.label ? `<p class="rules-embed-label">${escapeHtml(section.label)}</p>` : ""}${section.html}`,
        )
        .join("");
    return (
        `<aside class="rules-embed" data-kind="${kind}">` +
        `<header><a class="rules-embed-name" href="${escapeHtml(rulesHref(kind, id))}">${escapeHtml(name)}</a>` +
        (meta ? `<span class="rules-embed-meta">${escapeHtml(meta)}</span>` : "") +
        `</header>${factList}<div class="rules-embed-text">${text}</div>` +
        (source ? `<p class="rules-embed-source">${escapeHtml(source)}</p>` : "") +
        `</aside>\n`
    );
}

function spellCard(spell: SpellDetail): string {
    return card("spell", spell.id, spell.name, spellKind(spell), spellFacts(spell), spell.prose, spell.sourcebook);
}

function featCard(feat: FeatDetail): string {
    return card("feat", feat.id, feat.name, feat.types.join(", "), [], feat.prose, feat.source);
}

/** The entry as Markdown: its name and kind in bold, its facts, then its text as the codex writes it. */
function markdown(
    name: string,
    meta: string,
    facts: Fact[],
    text: [label: string | null, text: string | null | undefined][],
): string {
    const lines = [`**${name}** (${meta})`];
    for (const [label, value] of facts) {
        if (value !== null && value.trim() !== "") lines.push(`${label}: ${value}`);
    }
    const sections = text.flatMap(([label, value]) =>
        value?.trim() ? [label ? `**${label}**\n${value.trim()}` : value.trim()] : [],
    );
    return [lines.join("\n"), ...sections].join("\n\n");
}

function spellMarkdown(spell: SpellDetail): string {
    const kind = spellKind(spell);
    return markdown(spell.name, kind ? `spell; ${kind}` : "spell", spellFacts(spell), spellText(spell));
}

function featMarkdown(feat: FeatDetail): string {
    return markdown(feat.name, ["feat", ...feat.types].join("; "), [], featText(feat));
}
