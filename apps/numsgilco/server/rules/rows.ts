// Turns the codex into the rows of the rules tables (db/migrations/0008_pathfinder_rules.sql),
// checking every reference on the way. The logic is the Worker's seed (db/seed.ts there), with
// codex keys as ids instead of fresh ULIDs, so an import can update rows in place.
import type {
    Codex,
    CodexFeat,
    CodexSpell,
    ExtraSection,
    FeatMythic,
    PrereqGroup,
    PrereqOption,
    Ref,
    SourceRef,
    SpellGroup,
} from "./codex.ts";

interface Named {
    id: string;
    name: string;
}

export interface DeityRow extends Named {
    pantheon: string;
    alignment: string;
    areas_of_concern: string[];
    favored_weapon: string | null;
    pfs_legal: boolean;
}

export interface BloodlineRow extends Named {
    bloodrager: boolean;
}

export interface SpellRow extends Named {
    link: string;
    description: string;
    mythic_text: string | null;
    pfs_legal: boolean;
    school_id: string | null;
    deity_id: string | null;
    casting_time: string;
    range: string;
    area: string | null;
    effect: string | null;
    targets: string | null;
    duration: string;
    saving_throw: string | null;
    spell_resistance: string | null;
    sourcebook: string;
    sources: SourceRef[];
    dismissible: boolean;
    shapeable: boolean;
    verbal: boolean;
    somatic: boolean;
    material: boolean;
    focus: boolean;
    divine_focus: boolean;
    component_cost: number | null;
    components_text: string;
    race: string | null;
    descriptors: string[];
    extra: ExtraSection[];
}

export interface FeatRow extends Named {
    link: string;
    pfs_legal: boolean;
    types: string[];
    description: string;
    prerequisites: string | null;
    prerequisite_data: PrereqGroup[] | null;
    benefit: string;
    normal: string | null;
    special: string | null;
    goal: string | null;
    completion_benefit: string | null;
    combat_trick: string | null;
    mythic: FeatMythic | null;
    extra: ExtraSection[];
    source: string;
    sources: SourceRef[];
    multiples: boolean;
    min_bab: number | null;
    min_caster_level: number | null;
}

type Junction<K extends string> = Record<K, string>;
type Listed<K extends string, L extends string> = Junction<K> & Record<L, number> & { note: string | null };

/** Every rules table's rows, in foreign-key order: a table only refers to those above it. */
export interface RuleRows {
    classes: Named[];
    schools: Named[];
    subschools: Named[];
    deities: DeityRow[];
    domains: Named[];
    subdomains: Named[];
    domain_subdomains: Junction<"domain_id" | "subdomain_id">[];
    domain_deities: Junction<"domain_id" | "deity_id">[];
    subdomain_deities: Junction<"subdomain_id" | "deity_id">[];
    bloodlines: BloodlineRow[];
    patrons: Named[];
    mysteries: Named[];
    mystery_deities: Junction<"mystery_id" | "deity_id">[];
    psychic_disciplines: Named[];
    spells: SpellRow[];
    spell_subschools: Junction<"spell_id" | "subschool_id">[];
    spell_classes: (Junction<"spell_id" | "class_id"> & { level: number })[];
    domain_spells: Listed<"spell_id" | "domain_id", "level">[];
    subdomain_spells: Listed<"spell_id" | "subdomain_id", "level">[];
    bloodline_spells: Listed<"spell_id" | "bloodline_id", "class_level">[];
    patron_spells: Listed<"spell_id" | "patron_id", "class_level">[];
    mystery_spells: Listed<"mystery_id" | "spell_id", "class_level">[];
    discipline_spells: Listed<"spell_id" | "discipline_id", "class_level">[];
    feats: FeatRow[];
    feat_prerequisites: (Junction<"feat_id" | "required_feat_id"> & { note: string | null })[];
}

export type RuleTable = keyof RuleRows;

/** The tables that hold entries (with an `id`), as opposed to the links between them. */
export const ENTRY_TABLES = [
    "classes",
    "schools",
    "subschools",
    "deities",
    "domains",
    "subdomains",
    "bloodlines",
    "patrons",
    "mysteries",
    "psychic_disciplines",
    "spells",
    "feats",
] as const satisfies readonly RuleTable[];

export interface BuiltRows {
    rows: RuleRows;
    /** References that did not resolve, duplicates dropped: each was left out. */
    warnings: string[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────────

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const titleCase = (s: string): string => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** A key for a lookup the codex names but has no key for: ("class", "summoner (unchained)") → "class:summoner-unchained". */
export function lookupKey(kind: string, name: string): string {
    const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    return `${kind}:${slug}`;
}

// Spell class keys whose display name isn't just the key title-cased
const CLASS_NAMES: Record<string, string> = {
    "summoner (unchained)": "Summoner (Unchained)",
    redmantisassassin: "Red Mantis Assassin",
    sahirafiyun: "Sahir-Afiyun",
};

const className = (key: string): string => CLASS_NAMES[key] ?? titleCase(key);

// School "multiple" is Lissalan Snake Sigil (one variant per Thassilonian school)
const IGNORED_SCHOOLS = new Set(["multiple"]);
// "curse" is a descriptor scraped into the subschool list
const SUBSCHOOL_TO_DESCRIPTOR = new Set(["curse"]);
const IGNORED_SUBSCHOOLS = new Set(["see text"]);

function normalizeDescriptor(d: string): string {
    if (d === "mindaffecting") {
        return "mind-affecting";
    }
    // "see text for lesser planar ally" and the like
    if (d.startsWith("see text")) {
        return "see text";
    }
    return d;
}

function spellDescriptors(spell: CodexSpell): string[] {
    const fromSubschools = spell.subschools.filter((s) => SUBSCHOOL_TO_DESCRIPTOR.has(s));
    return [...new Set([...spell.descriptors, ...fromSubschools].map(normalizeDescriptor))];
}

function spellSubschoolNames(spell: CodexSpell): string[] {
    return spell.subschools.filter((s) => !SUBSCHOOL_TO_DESCRIPTOR.has(s) && !IGNORED_SUBSCHOOLS.has(s));
}

// Codex text uses curly apostrophes inconsistently ("nature’s ally")
const normalizeName = (s: string): string => s.toLowerCase().replace(/[‘’]/g, "'");

// Strips leftover punctuation, footnote asterisks and wrapping parentheses
function cleanNote(raw: string): string | null {
    const note = raw.replace(/\s+/g, " ").replace(/^[\s*().,;:/]+|[\s*().,;:/]+$/g, "");
    // Empty, or a source superscript glued to the name ("delayed consumptionAPG")
    if (!note || /^[A-Z0-9]{2,4}$/.test(note)) {
        return null;
    }
    return note;
}

/**
 * Expands a spell list entry into the spells it grants, with the entry's qualifier as a
 * note. Only spells named before the first sentence break count: "overwhelming presence. If
 * you are evil, replace … holy aura with unholy aura" grants overwhelming presence, and the
 * rest becomes the note.
 */
export function expandGroup(group: SpellGroup): { key: string; note: string | null }[] {
    const unique = [...new Map(group.spells.map((s) => [s.key, s])).values()];
    const [head = "", ...rest] = group.text.split(/\.(?=\s|\*)/);
    const headNorm = normalizeName(head);

    let granted = unique.filter((s) => headNorm.includes(normalizeName(s.name)));
    if (granted.length === 0) {
        granted = unique;
    }

    // Remove the granted spells' names from the entry; what's left is the note
    let remainder = head;
    for (const name of new Set(granted.map((s) => normalizeName(s.name)))) {
        const at = normalizeName(remainder).indexOf(name);
        if (at >= 0) {
            remainder = remainder.slice(0, at) + remainder.slice(at + name.length);
        }
    }
    const note = cleanNote([remainder, ...rest].join(" "));

    return granted.map((s) => ({ key: s.key, note }));
}

// "You can gain this feat multiple times", "You can take Extra Ki more than once", "This feat
// can be chosen multiple times"
const MULTIPLES_RE =
    /\b(?:can|may)\s+(?:gain|take|select|choose|be\s+(?:taken|selected|gained|chosen))\b[^.]{0,60}?\b(?:more than once|multiple times)/i;

function featTypes(feat: CodexFeat): string[] {
    const types = new Set(feat.types);
    if (feat.mythicOnly) {
        types.add("Mythic");
    }
    if (types.size === 0) {
        types.add("General");
    }
    return [...types];
}

// Options of prerequisites that must be met (not one of several alternatives)
function requiredOptions(groups: PrereqGroup[] | null): PrereqOption[] {
    return (groups ?? []).flatMap((g) => (g.anyOf.length === 1 ? g.anyOf : []));
}

function minValue(groups: PrereqGroup[] | null, type: string): number | null {
    const values = requiredOptions(groups).flatMap((o) => (o.type === type && o.value !== null ? [o.value] : []));
    return values.length ? Math.max(...values) : null;
}

// "(Acrobatics)" → "Acrobatics"; source citations like "(Ranged Tactics Toolbox 8)" → null
function featLinkNote(detail: string | null): string | null {
    const note = detail?.replace(/^\(|\)$/g, "").trim();
    if (!note || /\d$/.test(note)) {
        return null;
    }
    return note;
}

function extraSections(fields: ExtraSection[]): ExtraSection[] {
    return fields.filter((f) => f.value.trim()).map((f) => ({ label: f.label.trim() || "Note", value: f.value }));
}

// ─── Building ─────────────────────────────────────────────────────────────────────

/** Builds every row from the codex. Throws on a duplicate key; warns on a dangling reference. */
export function buildRows(codex: Codex): BuiltRows {
    const warnings: string[] = [];

    /** The keys of one kind of entry, to check references against. */
    class Keys {
        private readonly keys = new Set<string>();

        constructor(private readonly label: string) {}

        add(key: string): string {
            if (this.keys.has(key)) {
                throw new Error(`Duplicate ${this.label} key: ${key}`);
            }
            this.keys.add(key);
            return key;
        }

        /** The key, if it is one of these entries'; else a warning and null. */
        resolve(ref: Ref, context: string): string | null {
            if (ref.key && this.keys.has(ref.key)) {
                return ref.key;
            }
            warnings.push(`${context}: ${this.label} "${ref.name}" (${ref.key ?? "no key"}) not found`);
            return null;
        }
    }

    /** Link rows by primary key, so a duplicate is dropped (and reported). */
    class Links<T> {
        private readonly rows = new Map<string, T>();

        constructor(private readonly label: string) {}

        add(pk: (string | number)[], row: T, context: string): void {
            const id = pk.join("|");
            if (this.rows.has(id)) {
                warnings.push(`${context}: duplicate ${this.label} row ignored`);
                return;
            }
            this.rows.set(id, row);
        }

        get values(): T[] {
            return [...this.rows.values()];
        }
    }

    const spellKeys = new Keys("spell");
    const deityKeys = new Keys("deity");
    const domainKeys = new Keys("domain");
    const subdomainKeys = new Keys("subdomain");
    const bloodlineKeys = new Keys("bloodline");
    const patronKeys = new Keys("patron");
    const mysteryKeys = new Keys("mystery");
    const disciplineKeys = new Keys("psychic discipline");
    const featKeys = new Keys("feat");

    // Spells first: every spell list refers to them
    for (const spell of codex.spells) {
        spellKeys.add(spell.key);
    }

    // Lookups: classes, schools and subschools are whatever the spells use, keyed by name
    const lookup = (kind: string, names: string[], display: (name: string) => string) => {
        const ids = new Map([...new Set(names)].map((name) => [name, lookupKey(kind, name)]));
        const seen = new Keys(kind);
        const rows = [...ids].map(([name, id]) => ({ id: seen.add(id), name: display(name) }));
        return { ids, rows };
    };
    const classes = lookup(
        "class",
        codex.spells.flatMap((s) => s.levels.map((l) => l.class)),
        className,
    );
    const schools = lookup(
        "school",
        codex.spells.map((s) => s.school).filter((name) => !IGNORED_SCHOOLS.has(name)),
        capitalize,
    );
    const subschools = lookup("subschool", codex.spells.flatMap(spellSubschoolNames), capitalize);

    const deities: DeityRow[] = codex.deities.map((d) => ({
        id: deityKeys.add(d.key),
        name: d.name,
        pantheon: d.pantheon,
        alignment: d.alignment,
        areas_of_concern: d.areasOfConcern,
        favored_weapon: d.favoredWeapon,
        pfs_legal: d.pfsLegal,
    }));

    // Domains & subdomains

    const domains = codex.domains.map((d) => ({ id: domainKeys.add(d.key), name: d.name }));
    const subdomains = codex.subdomains.map((d) => ({ id: subdomainKeys.add(d.key), name: d.name }));

    const domainSubdomains = new Links<RuleRows["domain_subdomains"][number]>("domain_subdomains");
    const domainDeities = new Links<RuleRows["domain_deities"][number]>("domain_deities");
    const subdomainDeities = new Links<RuleRows["subdomain_deities"][number]>("subdomain_deities");
    const domainSpells = new Links<RuleRows["domain_spells"][number]>("domain_spells");
    const subdomainSpells = new Links<RuleRows["subdomain_spells"][number]>("subdomain_spells");

    /** Each spell of a list's entries, resolved, with its entry's level and note. */
    const listed = function* (groups: SpellGroup[], context: string) {
        for (const group of groups) {
            for (const { key, note } of expandGroup(group)) {
                const spellId = spellKeys.resolve({ name: key, key }, context);
                if (spellId) {
                    yield { spellId, level: group.level, note };
                }
            }
        }
    };

    for (const domain of codex.domains) {
        const context = `Domain ${domain.name}`;
        const domainId = domain.key;
        for (const ref of domain.subdomains) {
            const subdomainId = subdomainKeys.resolve(ref, context);
            if (subdomainId) {
                domainSubdomains.add(
                    [domainId, subdomainId],
                    { domain_id: domainId, subdomain_id: subdomainId },
                    context,
                );
            }
        }
        for (const ref of domain.deities) {
            const deityId = deityKeys.resolve(ref, context);
            if (deityId) {
                domainDeities.add([domainId, deityId], { domain_id: domainId, deity_id: deityId }, context);
            }
        }
        for (const { spellId, level, note } of listed(domain.spells, context)) {
            domainSpells.add([spellId, domainId], { spell_id: spellId, domain_id: domainId, level, note }, context);
        }
    }

    for (const subdomain of codex.subdomains) {
        const context = `Subdomain ${subdomain.name}`;
        const subdomainId = subdomain.key;
        for (const ref of subdomain.deities) {
            const deityId = deityKeys.resolve(ref, context);
            if (deityId) {
                subdomainDeities.add([subdomainId, deityId], { subdomain_id: subdomainId, deity_id: deityId }, context);
            }
        }
        for (const { spellId, level, note } of listed(subdomain.replacementSpells, context)) {
            subdomainSpells.add(
                [spellId, subdomainId],
                { spell_id: spellId, subdomain_id: subdomainId, level, note },
                context,
            );
        }
    }

    // Bloodlines (sorcerer and bloodrager), patrons, mysteries and psychic disciplines. Their
    // spell lists are keyed by the CLASS level at which each spell is granted.

    const bloodlines: BloodlineRow[] = [
        ...codex.bloodlines.map((b) => ({ id: bloodlineKeys.add(b.key), name: b.name, bloodrager: false })),
        ...codex.bloodragerBloodlines.map((b) => ({
            id: bloodlineKeys.add(b.key),
            name: `${b.name} (Bloodrager)`,
            bloodrager: true,
        })),
    ];
    const patrons = codex.patrons.map((p) => ({ id: patronKeys.add(p.key), name: p.name }));
    const mysteries = codex.mysteries.map((m) => ({ id: mysteryKeys.add(m.key), name: m.name }));
    const disciplines = codex.psychicDisciplines.map((d) => ({ id: disciplineKeys.add(d.key), name: d.name }));

    const bloodlineSpells = new Links<RuleRows["bloodline_spells"][number]>("bloodline_spells");
    const patronSpells = new Links<RuleRows["patron_spells"][number]>("patron_spells");
    const mysterySpells = new Links<RuleRows["mystery_spells"][number]>("mystery_spells");
    const mysteryDeities = new Links<RuleRows["mystery_deities"][number]>("mystery_deities");
    const disciplineSpells = new Links<RuleRows["discipline_spells"][number]>("discipline_spells");

    for (const bloodline of [...codex.bloodlines, ...codex.bloodragerBloodlines]) {
        const context = `Bloodline ${bloodline.key}`;
        for (const { spellId, level, note } of listed(bloodline.bonusSpells, context)) {
            bloodlineSpells.add(
                [spellId, bloodline.key],
                { spell_id: spellId, bloodline_id: bloodline.key, class_level: level, note },
                context,
            );
        }
    }

    for (const patron of codex.patrons) {
        const context = `Patron ${patron.name}`;
        for (const { spellId, level, note } of listed(patron.spells, context)) {
            patronSpells.add(
                [spellId, patron.key],
                { spell_id: spellId, patron_id: patron.key, class_level: level, note },
                context,
            );
        }
    }

    for (const mystery of codex.mysteries) {
        const context = `Mystery ${mystery.name}`;
        for (const ref of mystery.deities) {
            const deityId = deityKeys.resolve(ref, context);
            if (deityId) {
                mysteryDeities.add([mystery.key, deityId], { mystery_id: mystery.key, deity_id: deityId }, context);
            }
        }
        for (const { spellId, level, note } of listed(mystery.bonusSpells, context)) {
            mysterySpells.add(
                [mystery.key, spellId, level],
                { mystery_id: mystery.key, spell_id: spellId, class_level: level, note },
                context,
            );
        }
    }

    for (const discipline of codex.psychicDisciplines) {
        const context = `Psychic discipline ${discipline.name}`;
        for (const { spellId, level, note } of listed(discipline.bonusSpells, context)) {
            disciplineSpells.add(
                [spellId, discipline.key],
                { spell_id: spellId, discipline_id: discipline.key, class_level: level, note },
                context,
            );
        }
    }

    // Spells

    const spells: SpellRow[] = [];
    const spellSubschools = new Links<RuleRows["spell_subschools"][number]>("spell_subschools");
    const spellClasses = new Links<RuleRows["spell_classes"][number]>("spell_classes");

    for (const spell of codex.spells) {
        const context = `Spell ${spell.name}`;
        const spellId = spell.key;
        const c = spell.components;

        spells.push({
            id: spellId,
            name: spell.name,
            link: spell.url,
            description: spell.description,
            mythic_text: spell.mythic?.description ?? null,
            pfs_legal: spell.pfsLegal,
            school_id: schools.ids.get(spell.school) ?? null,
            deity_id: spell.deity ? deityKeys.resolve(spell.deity, context) : null,
            casting_time: spell.castingTime,
            range: spell.range ?? "",
            area: spell.area,
            effect: spell.effect,
            targets: spell.target,
            duration: spell.duration,
            saving_throw: spell.savingThrow,
            spell_resistance: spell.spellResistance,
            sourcebook: spell.sources[0]?.book ?? "",
            sources: spell.sources,
            dismissible: spell.duration.includes("(D)"),
            shapeable: `${spell.area ?? ""} ${spell.effect ?? ""}`.includes("(S)"),
            verbal: c.verbal,
            somatic: c.somatic,
            material: c.material,
            focus: c.focus,
            divine_focus: c.divineFocus,
            component_cost: c.materialCostGp,
            components_text: c.raw,
            race: spell.restriction ? capitalize(spell.restriction) : null,
            descriptors: spellDescriptors(spell),
            extra: extraSections(spell.otherFields),
        });

        for (const name of spellSubschoolNames(spell)) {
            const subschoolId = lookupKey("subschool", name);
            spellSubschools.add([spellId, subschoolId], { spell_id: spellId, subschool_id: subschoolId }, context);
        }
        for (const { class: name, level } of spell.levels) {
            const classId = lookupKey("class", name);
            spellClasses.add([spellId, classId], { spell_id: spellId, class_id: classId, level }, context);
        }
    }

    // Feats

    for (const feat of codex.feats) {
        featKeys.add(feat.key);
    }

    const feats: FeatRow[] = [];
    const featPrerequisites = new Links<RuleRows["feat_prerequisites"][number]>("feat_prerequisites");

    for (const feat of codex.feats) {
        const context = `Feat ${feat.name}`;
        const featId = feat.key;

        const mythic: FeatMythic | null = feat.mythic && {
            name: feat.mythic.name,
            flavor: feat.mythic.flavor,
            prerequisites: feat.mythic.prerequisitesText,
            benefit: feat.mythic.benefit,
            special: feat.mythic.special,
            sources: feat.mythic.sources,
        };

        feats.push({
            id: featId,
            name: feat.name,
            link: feat.url,
            pfs_legal: feat.pfsLegal,
            types: featTypes(feat),
            description: feat.flavor,
            prerequisites: feat.prerequisitesText,
            prerequisite_data: feat.prerequisites,
            benefit: feat.benefit,
            normal: feat.normal,
            special: feat.special,
            goal: feat.goal,
            completion_benefit: feat.completionBenefit,
            combat_trick: feat.combatTrick?.text ?? null,
            mythic,
            extra: extraSections(feat.otherFields),
            source: feat.sources[0]?.book ?? "",
            sources: feat.sources,
            multiples: MULTIPLES_RE.test(feat.special ?? ""),
            min_bab: minValue(feat.prerequisites, "baseAttackBonus"),
            min_caster_level: minValue(feat.prerequisites, "casterLevel"),
        });

        // Feat graph: only hard requirements, not one-of-several alternatives. The same feat
        // taken twice is one edge with both notes: Thunder and Fang needs "Weapon Focus
        // (earth breaker, klar)"
        const notes = new Map<string, string[]>();
        for (const option of requiredOptions(feat.prerequisites)) {
            if (option.type !== "feat" || !option.key) {
                continue;
            }
            const requiredId = featKeys.resolve({ name: option.text, key: option.key }, context);
            if (requiredId && requiredId !== featId) {
                const note = featLinkNote(option.detail);
                const list = notes.get(requiredId) ?? [];
                notes.set(requiredId, note && !list.includes(note) ? [...list, note] : list);
            }
        }
        for (const [requiredId, list] of notes) {
            featPrerequisites.add(
                [featId, requiredId],
                { feat_id: featId, required_feat_id: requiredId, note: list.join(", ") || null },
                context,
            );
        }
    }

    return {
        rows: {
            classes: classes.rows,
            schools: schools.rows,
            subschools: subschools.rows,
            deities,
            domains,
            subdomains,
            domain_subdomains: domainSubdomains.values,
            domain_deities: domainDeities.values,
            subdomain_deities: subdomainDeities.values,
            bloodlines,
            patrons,
            mysteries,
            mystery_deities: mysteryDeities.values,
            psychic_disciplines: disciplines,
            spells,
            spell_subschools: spellSubschools.values,
            spell_classes: spellClasses.values,
            domain_spells: domainSpells.values,
            subdomain_spells: subdomainSpells.values,
            bloodline_spells: bloodlineSpells.values,
            patron_spells: patronSpells.values,
            mystery_spells: mysterySpells.values,
            discipline_spells: disciplineSpells.values,
            feats,
            feat_prerequisites: featPrerequisites.values,
        },
        warnings,
    };
}
