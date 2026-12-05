-- Pathfinder 1E rules: spells, feats and what grants spells (classes, domains, bloodlines...),
-- as the Worker had them. Filled by `bun run import-rules` from data/codex.json, never by hand.
--
-- Every id is the entry's codex key ("spell:fireball", "bloodrager-bloodline:arcane"), or one
-- made from its name for the lookups the codex has no key for ("class:summoner-unchained").
-- An import updates rows in place, so links from notes and spellbooks survive it.
create domain rule_key as text collate "C" check (value ~ '^[a-z][a-z-]*:[a-z0-9-]+$');

-- ─── Lookups ────────────────────────────────────────────────────────────────────

create table classes (
    id rule_key primary key,
    name text not null unique
);

create table schools (
    id rule_key primary key,
    name text not null unique
);

create table subschools (
    id rule_key primary key,
    name text not null unique
);

create table deities (
    id rule_key primary key,
    name text not null unique,
    pantheon text,
    alignment text,
    areas_of_concern text[] not null default '{}',
    favored_weapon text,
    pfs_legal boolean not null default false
);

-- ─── What grants spells ─────────────────────────────────────────────────────────

create table domains (
    id rule_key primary key,
    name text not null unique
);

-- Shared between domains ("Shadow" is under both Darkness and Death): domain_subdomains.
create table subdomains (
    id rule_key primary key,
    name text not null unique
);

create table domain_subdomains (
    domain_id rule_key not null references domains (id),
    subdomain_id rule_key not null references subdomains (id),
    primary key (domain_id, subdomain_id)
);

create table domain_deities (
    domain_id rule_key not null references domains (id),
    deity_id rule_key not null references deities (id),
    primary key (domain_id, deity_id)
);

create table subdomain_deities (
    subdomain_id rule_key not null references subdomains (id),
    deity_id rule_key not null references deities (id),
    primary key (subdomain_id, deity_id)
);

-- Sorcerer and bloodrager bloodlines share names: bloodrager ones are "Aberrant (Bloodrager)",
-- flagged, since they grant spells at other class levels.
create table bloodlines (
    id rule_key primary key,
    name text not null unique,
    bloodrager boolean not null default false
);

create table patrons (
    id rule_key primary key,
    name text not null unique
);

create table mysteries (
    id rule_key primary key,
    name text not null unique
);

create table mystery_deities (
    mystery_id rule_key not null references mysteries (id),
    deity_id rule_key not null references deities (id),
    primary key (mystery_id, deity_id)
);

create table psychic_disciplines (
    id rule_key primary key,
    name text not null unique
);

-- ─── Spells ─────────────────────────────────────────────────────────────────────

-- Text columns (description, mythic text, extra sections) hold Markdown.
create table spells (
    id rule_key primary key,
    name text not null,
    -- Its Archive of Nethys page.
    link text,
    description text not null,
    -- The mythic version, "Augmented" paragraphs included.
    mythic_text text,
    pfs_legal boolean not null default false,
    school_id rule_key references schools (id),
    deity_id rule_key references deities (id),
    casting_time text not null default '',
    range text not null default '',
    area text,
    effect text,
    targets text,
    duration text not null default '',
    saving_throw text,
    spell_resistance text,
    -- The first source's book, for lists; every source is in `sources`: [{book, page, url}].
    sourcebook text not null,
    sources jsonb not null default '[]',
    dismissible boolean not null default false,
    shapeable boolean not null default false,
    verbal boolean not null default false,
    somatic boolean not null default false,
    material boolean not null default false,
    focus boolean not null default false,
    divine_focus boolean not null default false,
    -- In gp; fractional for silver and copper (2 sp = 0.2).
    component_cost real,
    -- As printed: "V, S, M (a flask of holy water worth 25 gp), DF".
    components_text text not null default '',
    -- A race (or other) restriction: "Sylph".
    race text,
    descriptors text[] not null default '{}',
    -- Labeled sections (tables, notes...): [{label, value}], Markdown values.
    extra jsonb not null default '[]'
);
create index spells_name_idx on spells (lower(name));
create index spells_school_id_idx on spells (school_id);
create index spells_descriptors_idx on spells using gin (descriptors);

-- A few spells have two subschools (Gate: creation and calling).
create table spell_subschools (
    spell_id rule_key not null references spells (id),
    subschool_id rule_key not null references subschools (id),
    primary key (spell_id, subschool_id)
);

create table spell_classes (
    spell_id rule_key not null references spells (id),
    class_id rule_key not null references classes (id),
    level smallint not null,
    primary key (spell_id, class_id)
);
create index spell_classes_class_id_idx on spell_classes (class_id, level);

-- In the lists below, `note` is the entry's qualifier: "air only" for "elemental body IV (air
-- only)". Domains and subdomains store the spell level; bloodlines, patrons, mysteries and
-- disciplines the CLASS level that grants the spell (server code converts).

create table domain_spells (
    spell_id rule_key not null references spells (id),
    domain_id rule_key not null references domains (id),
    level smallint not null,
    note text,
    primary key (spell_id, domain_id)
);
create index domain_spells_domain_id_idx on domain_spells (domain_id);

-- Only a subdomain's replacement spells: the rest of its list is its domain's.
create table subdomain_spells (
    spell_id rule_key not null references spells (id),
    subdomain_id rule_key not null references subdomains (id),
    level smallint not null,
    note text,
    primary key (spell_id, subdomain_id)
);
create index subdomain_spells_subdomain_id_idx on subdomain_spells (subdomain_id);

create table bloodline_spells (
    spell_id rule_key not null references spells (id),
    bloodline_id rule_key not null references bloodlines (id),
    class_level smallint not null,
    note text,
    primary key (spell_id, bloodline_id)
);
create index bloodline_spells_bloodline_id_idx on bloodline_spells (bloodline_id);

create table patron_spells (
    spell_id rule_key not null references spells (id),
    patron_id rule_key not null references patrons (id),
    class_level smallint not null,
    note text,
    primary key (spell_id, patron_id)
);
create index patron_spells_patron_id_idx on patron_spells (patron_id);

-- A mystery can grant the same spell at two class levels.
create table mystery_spells (
    mystery_id rule_key not null references mysteries (id),
    spell_id rule_key not null references spells (id),
    class_level smallint not null,
    note text,
    primary key (mystery_id, spell_id, class_level)
);
create index mystery_spells_spell_id_idx on mystery_spells (spell_id);

create table discipline_spells (
    spell_id rule_key not null references spells (id),
    discipline_id rule_key not null references psychic_disciplines (id),
    class_level smallint not null,
    note text,
    primary key (spell_id, discipline_id)
);
create index discipline_spells_discipline_id_idx on discipline_spells (discipline_id);

-- ─── Feats ──────────────────────────────────────────────────────────────────────

-- Text columns (benefit, normal, special...) hold Markdown.
create table feats (
    id rule_key primary key,
    name text not null,
    link text,
    pfs_legal boolean not null default false,
    -- Several per feat; untyped feats are "General".
    types text[] not null default '{}',
    -- The flavor text.
    description text not null,
    prerequisites text,
    -- The prerequisites, parsed: [{text, anyOf: [{type, text, name, value, detail, key}]}].
    prerequisite_data jsonb,
    benefit text not null,
    normal text,
    special text,
    goal text,
    completion_benefit text,
    -- Stamina combat trick (Pathfinder Unchained).
    combat_trick text,
    -- The mythic version: {name, flavor, prerequisites, benefit, special, sources}.
    mythic jsonb,
    extra jsonb not null default '[]',
    source text not null,
    sources jsonb not null default '[]',
    -- "You can gain this feat multiple times", from the Special text.
    multiples boolean not null default false,
    -- From prerequisite_data, for filtering.
    min_bab smallint,
    min_caster_level smallint
);
create index feats_name_idx on feats (lower(name));
create index feats_types_idx on feats using gin (types);

-- Required feats only, not one-of-several alternatives. `note` is the parameter ("Acrobatics"
-- for Skill Focus (Acrobatics)); the same feat required twice is one row with both.
create table feat_prerequisites (
    feat_id rule_key not null references feats (id),
    required_feat_id rule_key not null references feats (id),
    note text,
    primary key (feat_id, required_feat_id)
);
create index feat_prerequisites_required_feat_id_idx on feat_prerequisites (required_feat_id);
