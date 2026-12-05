// What grants a character spells (domains, bloodlines...), and the spells it grants now. Ported
// from the Worker (worker/routes/characterSources.ts there).
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { bloodlineLevel, disciplineLevel, evenClassLevel } from "./levels.ts";

export const SOURCE_TYPES = ["domain", "subdomain", "bloodline", "patron", "mystery", "discipline"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

const ruleId = z.string().min(1).max(100);

export const sourceInput = z.object({
    type: z.enum(SOURCE_TYPES),
    sourceId: ruleId.describe("The id of the domain, bloodline... (domain:fire, bloodline:draconic)"),
    domainId: ruleId.nullish().describe("A subdomain only: the domain it was taken from"),
});
export type SourceInput = z.output<typeof sourceInput>;

const TABLES: Record<SourceType, string> = {
    domain: "domains",
    subdomain: "subdomains",
    bloodline: "bloodlines",
    patron: "patrons",
    mystery: "mysteries",
    discipline: "psychic_disciplines",
};

/** Throws INVALID_INPUT unless every source exists and every subdomain belongs to its domain. */
export async function checkSources(db: SQL, sources: SourceInput[]): Promise<void> {
    for (const type of SOURCE_TYPES) {
        const ids = [...new Set(sources.filter((src) => src.type === type).map((src) => src.sourceId))];
        if (ids.length === 0) continue;
        const found = await db<{ id: string }[]>`
            select id from ${db(TABLES[type])} where id = any(${db.array(ids, "TEXT")})`;
        const missing = ids.filter((id) => !found.some((row) => row.id === id));
        if (missing.length > 0) {
            throw new RpcError("INVALID_INPUT", `No ${type} ${missing.join(", ")}`);
        }
    }
    for (const src of sources.filter((x) => x.type === "subdomain")) {
        if (!src.domainId) {
            throw new RpcError("INVALID_INPUT", `The subdomain ${src.sourceId} needs the domain it was taken from`);
        }
        const [pair] = await db`
            select 1 from domain_subdomains where domain_id = ${src.domainId} and subdomain_id = ${src.sourceId}`;
        if (!pair) {
            throw new RpcError("INVALID_INPUT", `The subdomain ${src.sourceId} is not one of ${src.domainId}'s`);
        }
    }
}

/** The same source twice is once; only subdomains keep a domain. */
export function normalizeSources(sources: SourceInput[]): (SourceInput & { domainId: string | null })[] {
    const seen = new Set<string>();
    return sources
        .map((src) => ({ ...src, domainId: src.type === "subdomain" ? (src.domainId ?? null) : null }))
        .filter((src) => {
            const key = `${src.type}:${src.sourceId}:${src.domainId ?? ""}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}

export interface CharacterSource {
    id: string;
    type: SourceType;
    sourceId: string;
    /** "?" when the rule left the codex. */
    name: string;
    domainId: string | null;
    domainName: string | null;
}

/** A character's sources with their names, by type then name. */
export function loadSources(db: SQL, characterId: string): Promise<CharacterSource[]> {
    return db<CharacterSource[]>`
        select cs.id, cs.type, cs.source_id as "sourceId",
            coalesce(d.name, sd.name, b.name, p.name, m.name, pd.name, '?') as name,
            cs.domain_id as "domainId", parent.name as "domainName"
        from character_sources cs
        left join domains d on cs.type = 'domain' and d.id = cs.source_id
        left join subdomains sd on cs.type = 'subdomain' and sd.id = cs.source_id
        left join bloodlines b on cs.type = 'bloodline' and b.id = cs.source_id
        left join patrons p on cs.type = 'patron' and p.id = cs.source_id
        left join mysteries m on cs.type = 'mystery' and m.id = cs.source_id
        left join psychic_disciplines pd on cs.type = 'discipline' and pd.id = cs.source_id
        left join domains parent on parent.id = cs.domain_id
        where cs.character_id = ${characterId}
        order by cs.type, name`.then((rows) => [...rows]);
}

export interface GrantedSpell {
    spellId: string;
    name: string;
    level: number;
    school: string | null;
    /** List-entry qualifiers: "air only". */
    notes: string[];
    /** "Fire domain", "Arcane bloodline"... */
    sources: string[];
}

interface ListRow {
    spellId: string;
    name: string;
    school: string | null;
    ownerId: string;
    level: number;
    note: string | null;
    bloodrager: boolean;
}

/** One list table's rows for some owners, up to a level (spell level, or class level). */
function listRows(db: SQL, table: string, ownerColumn: string, levelColumn: string, ids: string[], max: number) {
    if (ids.length === 0) return Promise.resolve([] as ListRow[]);
    return db<ListRow[]>`
        select spells.id as "spellId", spells.name, schools.name as school, x.${db(ownerColumn)} as "ownerId",
            x.${db(levelColumn)} as level, x.note,
            ${table === "bloodline_spells" ? db`(select bloodrager from bloodlines where id = x.bloodline_id)` : db`false`}
                as bloodrager
        from ${db(table)} x
        join spells on spells.id = x.spell_id
        left join schools on schools.id = spells.school_id
        where x.${db(ownerColumn)} = any(${db.array(ids, "TEXT")}) and x.${db(levelColumn)} <= ${max}`;
}

/**
 * The spells the sources grant at this point: domain and subdomain spells up to the highest spell
 * level the character has slots for (all of them while no slot is set); bloodline, patron,
 * mystery and discipline spells whose class level the character has reached. A subdomain's list
 * is its domain's with the replacement spells swapped in at their levels. Computed, never stored.
 */
export async function grantedSpells(
    db: SQL,
    character: { level: number; slots: number[] },
    sources: CharacterSource[],
): Promise<GrantedSpell[]> {
    const topSlot = character.slots.findLastIndex((n) => n > 0);
    const maxLevel = topSlot >= 0 ? topSlot : 9;

    const idsOf = (type: SourceType) => sources.filter((src) => src.type === type).map((src) => src.sourceId);
    const subdomains = sources.filter((src) => src.type === "subdomain");
    const domainIds = [...new Set([...idsOf("domain"), ...subdomains.flatMap((src) => src.domainId ?? [])])];

    const [domainRows, subdomainRows, bloodlineRows, patronRows, mysteryRows, disciplineRows] = await Promise.all([
        listRows(db, "domain_spells", "domain_id", "level", domainIds, maxLevel),
        listRows(db, "subdomain_spells", "subdomain_id", "level", idsOf("subdomain"), maxLevel),
        listRows(db, "bloodline_spells", "bloodline_id", "class_level", idsOf("bloodline"), character.level),
        listRows(db, "patron_spells", "patron_id", "class_level", idsOf("patron"), character.level),
        listRows(db, "mystery_spells", "mystery_id", "class_level", idsOf("mystery"), character.level),
        listRows(db, "discipline_spells", "discipline_id", "class_level", idsOf("discipline"), character.level),
    ]);

    // One entry per spell and level; a spell granted twice lists both sources.
    const granted = new Map<string, GrantedSpell>();
    const grant = (row: ListRow, level: number, source: CharacterSource) => {
        const key = `${row.spellId}:${level}`;
        const entry = granted.get(key) ?? {
            spellId: row.spellId,
            name: row.name,
            level,
            school: row.school,
            notes: [],
            sources: [],
        };
        const label = `${source.name} ${source.type}`;
        if (!entry.sources.includes(label)) entry.sources.push(label);
        if (row.note && !entry.notes.includes(row.note)) entry.notes.push(row.note);
        granted.set(key, entry);
    };
    const own = (rows: ListRow[], id: string) => rows.filter((row) => row.ownerId === id);

    for (const src of sources) {
        switch (src.type) {
            case "domain":
                for (const row of own(domainRows, src.sourceId)) grant(row, row.level, src);
                break;
            case "subdomain": {
                const replacements = own(subdomainRows, src.sourceId);
                const replaced = new Set(replacements.map((row) => row.level));
                const kept = own(domainRows, src.domainId ?? "").filter((row) => !replaced.has(row.level));
                for (const row of [...kept, ...replacements]) grant(row, row.level, src);
                break;
            }
            case "bloodline":
                for (const row of own(bloodlineRows, src.sourceId)) {
                    grant(row, bloodlineLevel(row.bloodrager, row.level), src);
                }
                break;
            case "patron":
                for (const row of own(patronRows, src.sourceId)) grant(row, evenClassLevel(row.level), src);
                break;
            case "mystery":
                for (const row of own(mysteryRows, src.sourceId)) grant(row, evenClassLevel(row.level), src);
                break;
            case "discipline":
                for (const row of own(disciplineRows, src.sourceId)) grant(row, disciplineLevel(row.level), src);
                break;
        }
    }

    return [...granted.values()].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}
