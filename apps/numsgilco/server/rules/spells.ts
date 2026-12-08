// Spell search and detail, ported from the Worker (worker/routes/spells.ts there).
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { ExtraSection, SourceRef } from "./codex.ts";
import { bloodlineLevel, disciplineLevel, evenClassLevel } from "./levels.ts";
import { type ProseSection, proseSections } from "./prose.ts";

/** What grants spells: a spell can be searched by any of them. */
export const SPELL_SOURCES = ["class", "domain", "subdomain", "bloodline", "patron", "mystery", "discipline"] as const;
export type SpellSource = (typeof SPELL_SOURCES)[number];

interface SourceTable {
    table: string;
    /** The column naming the class, domain... */
    column: string;
    /** The spell's level when obtained from this source, over the alias `x`. */
    level: (db: SQL) => SQL.Query<unknown>;
}

const SOURCE_TABLES: Record<SpellSource, SourceTable> = {
    class: { table: "spell_classes", column: "class_id", level: (db) => db`x.level` },
    domain: { table: "domain_spells", column: "domain_id", level: (db) => db`x.level` },
    subdomain: { table: "subdomain_spells", column: "subdomain_id", level: (db) => db`x.level` },
    bloodline: {
        table: "bloodline_spells",
        column: "bloodline_id",
        level: (db) => db`case
            when x.bloodline_id in (select id from bloodlines where bloodrager) then (x.class_level - 4) / 3
            else (x.class_level - 1) / 2
        end`,
    },
    patron: { table: "patron_spells", column: "patron_id", level: (db) => db`x.class_level / 2` },
    mystery: { table: "mystery_spells", column: "mystery_id", level: (db) => db`x.class_level / 2` },
    // Integer division: class level 1 gives 0, hence greatest.
    discipline: {
        table: "discipline_spells",
        column: "discipline_id",
        level: (db) => db`greatest(1, x.class_level / 2)`,
    },
};

const ruleId = z.string().min(1).max(100);
const ids = z.array(ruleId).max(100).default([]).describe("Ids, any of which matches");

/** The search's input: every filter is optional, and filters combine with AND. */
export const spellSearchInput = z.object({
    name: z.string().trim().max(100).optional().describe("Part of the spell's name, any case"),
    levels: z.array(z.number().int().min(0).max(9)).max(10).default([]).describe("Spell levels, any of which matches"),
    schools: ids,
    subschools: ids,
    descriptors: z.array(z.string().max(60)).max(50).default([]).describe("Descriptors (fire, mind-affecting...)"),
    // The sources are OR'd: a spell from the wizard list OR the Fire domain matches.
    class: ids,
    domain: ids,
    subdomain: ids,
    bloodline: ids,
    patron: ids,
    mystery: ids,
    discipline: ids,
    sort: z.enum(["name", "level"]).default("name"),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
});
export type SpellSearch = z.output<typeof spellSearchInput>;

export interface SpellListItem {
    id: string;
    name: string;
    /** The lowest level among the matching sources (any source with no source filter). */
    level: number | null;
    school: string | null;
    /** "Calling, Creation": a few spells have two. */
    subschool: string | null;
    descriptors: string[];
    sourcebook: string;
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/** The sources the search is scoped to: those with ids, or every one (unrestricted) when none has. */
function activeSources(search: SpellSearch): { source: SourceTable; ids: string[] }[] {
    const selected = SPELL_SOURCES.filter((kind) => search[kind].length > 0);
    return (selected.length > 0 ? selected : SPELL_SOURCES).map((kind) => ({
        source: SOURCE_TABLES[kind],
        ids: search[kind],
    }));
}

/** Rows of `source` that grant the current spell, within the chosen ids and levels. */
function sourceCondition(db: SQL, source: SourceTable, ids: string[], levels: number[]): SQL.Query<unknown> {
    return db`x.spell_id = spells.id
        ${ids.length > 0 ? db`and ${db(`x.${source.column}`)} = any(${db.array(ids, "TEXT")})` : db``}
        ${levels.length > 0 ? db`and ${source.level(db)} = any(${db.array(levels, "INT4")})` : db``}`;
}

/** The search's filters, each starting with `and`, as one fragment (an empty list is not one). */
function filters(db: SQL, search: SpellSearch): SQL.Query<unknown> {
    const list = filterList(db, search);
    return list.length > 0 ? db`${list}` : db``;
}

function filterList(db: SQL, search: SpellSearch): SQL.Query<unknown>[] {
    const list: SQL.Query<unknown>[] = [];
    if (search.name) {
        list.push(db`and spells.name ilike ${`%${escapeLike(search.name)}%`}`);
    }
    if (search.schools.length > 0) {
        list.push(db`and spells.school_id = any(${db.array(search.schools, "TEXT")})`);
    }
    if (search.subschools.length > 0) {
        list.push(db`and exists (
            select 1 from spell_subschools
            where spell_id = spells.id and subschool_id = any(${db.array(search.subschools, "TEXT")}))`);
    }
    if (search.descriptors.length > 0) {
        list.push(db`and spells.descriptors && ${db.array(search.descriptors, "TEXT")}`);
    }
    const bySource = SPELL_SOURCES.some((kind) => search[kind].length > 0);
    if (bySource || search.levels.length > 0) {
        const exists = activeSources(search).map(
            ({ source, ids }, at) =>
                db`${at > 0 ? db`or` : db``} exists (
                    select 1 from ${db(source.table)} x where ${sourceCondition(db, source, ids, search.levels)})`,
        );
        list.push(db`and (${exists})`);
    }
    return list;
}

/** The lowest level among the active sources (and chosen levels); least() skips nulls. */
function levelExpression(db: SQL, search: SpellSearch): SQL.Query<unknown> {
    const minimums = activeSources(search).map(
        ({ source, ids }, at) =>
            db`${at > 0 ? db`,` : db``} (select min(${source.level(db)}) from ${db(source.table)} x
                where ${sourceCondition(db, source, ids, search.levels)})`,
    );
    return db`least(${minimums})`;
}

export interface SpellDetail {
    id: string;
    name: string;
    link: string | null;
    description: string;
    mythicText: string | null;
    pfsLegal: boolean;
    school: { id: string; name: string } | null;
    subschools: { id: string; name: string }[];
    deity: { id: string; name: string } | null;
    descriptors: string[];
    castingTime: string;
    range: string;
    area: string | null;
    effect: string | null;
    targets: string | null;
    duration: string;
    savingThrow: string | null;
    spellResistance: string | null;
    sourcebook: string;
    sources: SourceRef[];
    components: {
        verbal: boolean;
        somatic: boolean;
        material: boolean;
        focus: boolean;
        divineFocus: boolean;
        cost: number | null;
        text: string;
    };
    dismissible: boolean;
    shapeable: boolean;
    race: string | null;
    extra: ExtraSection[];
    classes: { id: string; name: string; level: number }[];
    domains: Listing[];
    subdomains: Listing[];
    /** Below, `level` is the spell level and `classLevel` the class level that grants it. */
    bloodlines: ClassListing[];
    patrons: ClassListing[];
    mysteries: ClassListing[];
    disciplines: ClassListing[];
    /** The description, the mythic text and the extra sections, as HTML for the page. */
    prose: ProseSection[];
}

interface Listing {
    id: string;
    name: string;
    level: number;
    note: string | null;
}

interface ClassListing extends Listing {
    classLevel: number;
}

interface SpellRow {
    id: string;
    name: string;
    link: string | null;
    description: string;
    mythic_text: string | null;
    pfs_legal: boolean;
    school_id: string | null;
    school_name: string | null;
    deity_id: string | null;
    deity_name: string | null;
    descriptors: string[];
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
    verbal: boolean;
    somatic: boolean;
    material: boolean;
    focus: boolean;
    divine_focus: boolean;
    component_cost: number | null;
    components_text: string;
    dismissible: boolean;
    shapeable: boolean;
    race: string | null;
    extra: ExtraSection[];
}

interface ListRow {
    id: string;
    name: string;
    level: number;
    note: string | null;
    bloodrager?: boolean;
}

export const spells = {
    /** A page of the spells matching `search`, and how many match in all. */
    async search(db: SQL, search: SpellSearch): Promise<{ data: SpellListItem[]; total: number }> {
        const level = levelExpression(db, search);
        const order =
            search.sort === "level" ? db`order by level asc nulls last, spells.name` : db`order by spells.name`;
        const [[count], data] = await Promise.all([
            db<{ total: number }[]>`select count(*)::int as total from spells where true ${filters(db, search)}`,
            db<SpellListItem[]>`
                select spells.id, spells.name, ${level} as level, schools.name as school,
                    (select string_agg(subschools.name, ', ' order by subschools.name)
                        from spell_subschools join subschools on subschools.id = spell_subschools.subschool_id
                        where spell_subschools.spell_id = spells.id) as subschool,
                    spells.descriptors, spells.sourcebook
                from spells left join schools on schools.id = spells.school_id
                where true ${filters(db, search)}
                ${order}, spells.id
                limit ${search.limit} offset ${search.offset}`,
        ]);
        return { data: [...data], total: count?.total ?? 0 };
    },

    /** A spell with every list it is on. NOT_FOUND when there is no such spell. */
    async get(db: SQL, id: string): Promise<SpellDetail> {
        const [[spell], subschools, classes, domains, subdomains, bloodlines, patrons, mysteries, disciplines] =
            await Promise.all([
                db<SpellRow[]>`
                    select spells.*, schools.name as school_name, deities.name as deity_name
                    from spells
                    left join schools on schools.id = spells.school_id
                    left join deities on deities.id = spells.deity_id
                    where spells.id = ${id}`,
                db<{ id: string; name: string }[]>`
                    select subschools.id, subschools.name from spell_subschools
                    join subschools on subschools.id = spell_subschools.subschool_id
                    where spell_subschools.spell_id = ${id} order by subschools.name`,
                db<{ id: string; name: string; level: number }[]>`
                    select classes.id, classes.name, x.level from spell_classes x
                    join classes on classes.id = x.class_id
                    where x.spell_id = ${id} order by x.level, classes.name`,
                db<ListRow[]>`
                    select domains.id, domains.name, x.level, x.note from domain_spells x
                    join domains on domains.id = x.domain_id
                    where x.spell_id = ${id} order by x.level, domains.name`,
                db<ListRow[]>`
                    select subdomains.id, subdomains.name, x.level, x.note from subdomain_spells x
                    join subdomains on subdomains.id = x.subdomain_id
                    where x.spell_id = ${id} order by x.level, subdomains.name`,
                db<ListRow[]>`
                    select bloodlines.id, bloodlines.name, x.class_level as level, x.note, bloodlines.bloodrager
                    from bloodline_spells x join bloodlines on bloodlines.id = x.bloodline_id
                    where x.spell_id = ${id} order by x.class_level, bloodlines.name`,
                db<ListRow[]>`
                    select patrons.id, patrons.name, x.class_level as level, x.note from patron_spells x
                    join patrons on patrons.id = x.patron_id
                    where x.spell_id = ${id} order by x.class_level, patrons.name`,
                db<ListRow[]>`
                    select mysteries.id, mysteries.name, x.class_level as level, x.note from mystery_spells x
                    join mysteries on mysteries.id = x.mystery_id
                    where x.spell_id = ${id} order by x.class_level, mysteries.name`,
                db<ListRow[]>`
                    select psychic_disciplines.id, psychic_disciplines.name, x.class_level as level, x.note
                    from discipline_spells x join psychic_disciplines on psychic_disciplines.id = x.discipline_id
                    where x.spell_id = ${id} order by x.class_level, psychic_disciplines.name`,
            ]);
        if (!spell) {
            throw new RpcError("NOT_FOUND", `No spell ${id}`);
        }

        const listing = (row: ListRow): Listing => ({ id: row.id, name: row.name, level: row.level, note: row.note });
        const byClassLevel = (rows: ListRow[], toLevel: (row: ListRow) => number): ClassListing[] =>
            rows.map((row) => ({ ...listing(row), level: toLevel(row), classLevel: row.level }));

        return {
            id: spell.id,
            name: spell.name,
            link: spell.link,
            description: spell.description,
            mythicText: spell.mythic_text,
            pfsLegal: spell.pfs_legal,
            school: spell.school_id && spell.school_name ? { id: spell.school_id, name: spell.school_name } : null,
            subschools: [...subschools],
            deity: spell.deity_id && spell.deity_name ? { id: spell.deity_id, name: spell.deity_name } : null,
            descriptors: spell.descriptors,
            castingTime: spell.casting_time,
            range: spell.range,
            area: spell.area,
            effect: spell.effect,
            targets: spell.targets,
            duration: spell.duration,
            savingThrow: spell.saving_throw,
            spellResistance: spell.spell_resistance,
            sourcebook: spell.sourcebook,
            sources: spell.sources,
            components: {
                verbal: spell.verbal,
                somatic: spell.somatic,
                material: spell.material,
                focus: spell.focus,
                divineFocus: spell.divine_focus,
                cost: spell.component_cost,
                text: spell.components_text,
            },
            dismissible: spell.dismissible,
            shapeable: spell.shapeable,
            race: spell.race,
            extra: spell.extra,
            classes: [...classes],
            domains: domains.map(listing),
            subdomains: subdomains.map(listing),
            bloodlines: byClassLevel(bloodlines, (row) => bloodlineLevel(row.bloodrager ?? false, row.level)),
            patrons: byClassLevel(patrons, (row) => evenClassLevel(row.level)),
            mysteries: byClassLevel(mysteries, (row) => evenClassLevel(row.level)),
            disciplines: byClassLevel(disciplines, (row) => disciplineLevel(row.level)),
            prose: proseSections(
                spellText({ description: spell.description, mythicText: spell.mythic_text, extra: spell.extra }),
            ),
        };
    },
};

/** A spell's text as the codex writes it (Markdown): its description, the mythic text, the extra sections. */
export function spellText(
    spell: Pick<SpellDetail, "description" | "mythicText" | "extra">,
): [label: string | null, text: string | null | undefined][] {
    return [
        [null, spell.description],
        ["Mythic", spell.mythicText],
        ...spell.extra.map((section): [string, string] => [section.label, section.value]),
    ];
}
