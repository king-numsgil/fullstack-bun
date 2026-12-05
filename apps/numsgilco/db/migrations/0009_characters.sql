-- Characters and their spellbooks, as the Worker had them. A character is one spellcasting class
-- (a multiclass caster is two characters), seen and changed by its owner only.
--
-- Spells and classes are referenced without `on delete`: an import that would remove a rule a
-- spellbook still uses fails, and says which, rather than quietly emptying a spellbook.

create table characters (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    name text not null check (length(btrim(name)) > 0),
    class_id rule_key not null references classes (id),
    level smallint not null default 1 check (level between 1 and 20),
    -- Prepared caster (wizard, cleric...) or spontaneous (sorcerer, oracle...).
    prepared boolean not null default true,
    -- Spells per day depend on class, level and ability score, so the player enters them:
    -- slots[n] is the number of level-n slots (n from 0 to 9), slots_used[n] how many a
    -- spontaneous caster has spent today.
    slots jsonb not null default '[0,0,0,0,0,0,0,0,0,0]' check (jsonb_array_length(slots) = 10),
    slots_used jsonb not null default '[0,0,0,0,0,0,0,0,0,0]' check (jsonb_array_length(slots_used) = 10),
    updated_at timestamptz not null default now()
);
create index characters_user_id_idx on characters (user_id);

-- What grants the character spells: domains, bloodlines, psychic disciplines... Any number of
-- any type (archetypes mix them). `source_id` is an id from the table its type names; a
-- subdomain also keeps the domain it was taken from, whose list it changes (subdomains are
-- shared between domains).
create table character_sources (
    id ulid primary key,
    character_id ulid not null references characters (id) on delete cascade,
    type text not null check (type in ('domain', 'subdomain', 'bloodline', 'patron', 'mystery', 'discipline')),
    source_id rule_key not null,
    domain_id rule_key references domains (id),
    check ((type = 'subdomain') = (domain_id is not null)),
    unique nulls not distinct (character_id, type, source_id, domain_id)
);

-- Spells known, or a wizard's spellbook, at the level the character casts them.
create table character_spells (
    character_id ulid not null references characters (id) on delete cascade,
    spell_id rule_key not null references spells (id),
    level smallint not null check (level between 0 and 9),
    primary key (character_id, spell_id)
);
create index character_spells_spell_id_idx on character_spells (spell_id);

-- Today's prepared slots: one row per slot, so a spell can be prepared twice, in a slot of its
-- level or higher.
create table prepared_spells (
    id ulid primary key,
    character_id ulid not null references characters (id) on delete cascade,
    spell_id rule_key not null references spells (id),
    level smallint not null check (level between 0 and 9),
    -- Spent today (`cast` is a reserved word).
    is_cast boolean not null default false
);
create index prepared_spells_character_id_idx on prepared_spells (character_id);
create index prepared_spells_spell_id_idx on prepared_spells (spell_id);
