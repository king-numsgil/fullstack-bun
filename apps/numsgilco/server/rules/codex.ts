// The shapes of data/codex.json (the Archive of Nethys scrape), and of the JSON columns the
// rules tables keep from it. Records refer to each other by codex key ("spell:abeyance").

/** A book reference. */
export interface SourceRef {
    book: string;
    page: number | null;
    url: string;
}

/** A labeled extra section (tables, notes, haunt statistics...): Markdown values. */
export interface ExtraSection {
    label: string;
    value: string;
}

/** One prerequisite: met by any one of its options ("Endurance or armor training"). */
export interface PrereqGroup {
    text: string;
    anyOf: PrereqOption[];
}

export interface PrereqOption {
    // feat, ability, skillRanks, classFeature, baseAttackBonus, race, classLevel,
    // spellcasting, deity, proficiency, characterLevel, casterLevel, alignment,
    // size, baseSave, mythicTier or special
    type: string;
    text: string;
    name: string | null;
    value: number | null;
    detail: string | null;
    /** Codex key of the referenced record: "feat:iron-will", "spell:bestow-curse". */
    key: string | null;
}

/** The mythic version of a feat (Mythic Adventures), shown on the base feat. */
export interface FeatMythic {
    name: string;
    flavor: string;
    prerequisites: string | null;
    benefit: string;
    special: string | null;
    sources: SourceRef[];
}

export interface Ref {
    name: string;
    key: string | null;
}

/** One entry of a spell list. `text` is the entry as printed: "elemental body IV (air only)". */
export interface SpellGroup {
    level: number;
    spells: { name: string; key: string }[];
    text: string;
}

export interface CodexSpell {
    key: string;
    name: string;
    url: string;
    pfsLegal: boolean;
    sources: SourceRef[];
    school: string;
    subschools: string[];
    descriptors: string[];
    levels: { class: string; level: number }[];
    deity: Ref | null;
    castingTime: string;
    components: {
        verbal: boolean;
        somatic: boolean;
        material: boolean;
        focus: boolean;
        divineFocus: boolean;
        raw: string;
        materialCostGp: number | null;
    };
    range: string | null;
    area: string | null;
    effect: string | null;
    target: string | null;
    duration: string;
    savingThrow: string | null;
    spellResistance: string | null;
    otherFields: ExtraSection[];
    description: string;
    mythic: { name: string; sources: SourceRef[]; description: string } | null;
    restriction: string | null;
}

export interface CodexDeity {
    key: string;
    name: string;
    pfsLegal: boolean;
    pantheon: string;
    alignment: string;
    areasOfConcern: string[];
    favoredWeapon: string | null;
}

export interface CodexDomain {
    key: string;
    name: string;
    deities: Ref[];
    subdomains: Ref[];
    spells: SpellGroup[];
}

export interface CodexSubdomain {
    key: string;
    name: string;
    deities: Ref[];
    replacementSpells: SpellGroup[];
}

export interface CodexBloodline {
    key: string;
    name: string;
    bonusSpells: SpellGroup[];
}

export interface CodexMystery {
    key: string;
    name: string;
    deities: Ref[];
    bonusSpells: SpellGroup[];
}

export interface CodexPsychicDiscipline {
    key: string;
    name: string;
    bonusSpells: SpellGroup[];
}

export interface CodexPatron {
    key: string;
    name: string;
    spells: SpellGroup[];
}

export interface CodexFeatBody {
    flavor: string;
    prerequisitesText: string | null;
    prerequisites: PrereqGroup[] | null;
    benefit: string;
    normal: string | null;
    special: string | null;
    otherFields: ExtraSection[];
    sources: SourceRef[];
}

export interface CodexFeat extends CodexFeatBody {
    key: string;
    name: string;
    url: string;
    pfsLegal: boolean;
    types: string[];
    goal: string | null;
    completionBenefit: string | null;
    combatTrick: { sources: SourceRef[]; text: string } | null;
    mythic: (CodexFeatBody & { name: string }) | null;
    mythicOnly: boolean;
}

export interface Codex {
    generatedAt: string;
    spells: CodexSpell[];
    deities: CodexDeity[];
    domains: CodexDomain[];
    subdomains: CodexSubdomain[];
    bloodlines: CodexBloodline[];
    bloodragerBloodlines: CodexBloodline[];
    mysteries: CodexMystery[];
    psychicDisciplines: CodexPsychicDiscipline[];
    patrons: CodexPatron[];
    feats: CodexFeat[];
}
