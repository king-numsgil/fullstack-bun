// The one-off import of the old app's spellbooks (the Cloudflare Worker's database) into this
// one, run at go-live after the rules import (`bun run import-spellbooks`). The Worker's rules have
// ids of their own, so every reference goes across by name: classes, domains, bloodlines... by
// their unique names, spells by their Archive of Nethys link, then by name. Its users go across by
// their Discord account.
//
// Characters keep their ids (the Worker's are ULIDs too), so a character already here is left
// alone by a second run: the import never overwrites what was changed since, unless asked to.
import type { SQL } from "bun";
import { ulid } from "../ulid.ts";
import type { SourceType } from "./character-sources.ts";

/** What the Worker holds, with names in place of its rule ids. */
export interface WorkerData {
    users: { id: string; name: string; discordId: string }[];
    characters: {
        id: string;
        userId: string;
        name: string;
        className: string;
        level: number;
        prepared: boolean;
        slots: number[];
        slotsUsed: number[];
    }[];
    sources: { id: string; characterId: string; type: SourceType; name: string; domainName: string | null }[];
    spells: { characterId: string; level: number; name: string; link: string | null }[];
    prepared: { id: string; characterId: string; level: number; cast: boolean; name: string; link: string | null }[];
}

/** The Worker's users with a Discord account (`discordId`: only that one), and their spellbooks. */
export async function readWorker(old: SQL, discordId?: string): Promise<WorkerData> {
    const users = await old<WorkerData["users"]>`
        select u.id, u.name, a.account_id as "discordId"
        from users u join accounts a on a.user_id = u.id and a.provider_id = 'discord'
        where ${discordId ? old`a.account_id = ${discordId}` : old`true`}
        order by u.created_at, u.id`;
    const userIds = users.map((user) => user.id);
    const characters = await old<WorkerData["characters"]>`
        select c.id, c.user_id as "userId", c.name, cl.name as "className", c.level, c.prepared, c.slots,
            c.slots_used as "slotsUsed"
        from characters c join classes cl on cl.id = c.class_id
        where c.user_id = any(${old.array(userIds, "TEXT")})
        order by c.created_at, c.id`;
    const ids = old.array(
        characters.map((character) => character.id),
        "TEXT",
    );
    const [sources, spells, prepared] = await Promise.all([
        old<WorkerData["sources"]>`
            select cs.id, cs.character_id as "characterId", cs.type,
                coalesce(d.name, sd.name, b.name, p.name, m.name, pd.name, cs.source_id) as name,
                parent.name as "domainName"
            from character_sources cs
            left join domains d on cs.type = 'domain' and d.id = cs.source_id
            left join subdomains sd on cs.type = 'subdomain' and sd.id = cs.source_id
            left join bloodlines b on cs.type = 'bloodline' and b.id = cs.source_id
            left join patrons p on cs.type = 'patron' and p.id = cs.source_id
            left join mysteries m on cs.type = 'mystery' and m.id = cs.source_id
            left join psychic_disciplines pd on cs.type = 'discipline' and pd.id = cs.source_id
            left join domains parent on parent.id = cs.domain_id
            where cs.character_id = any(${ids})`,
        old<WorkerData["spells"]>`
            select x.character_id as "characterId", x.level, s.name, s.link
            from character_spells x join spells s on s.id = x.spell_id
            where x.character_id = any(${ids})`,
        old<WorkerData["prepared"]>`
            select x.id, x.character_id as "characterId", x.level, x.cast, s.name, s.link
            from prepared_spells x join spells s on s.id = x.spell_id
            where x.character_id = any(${ids})`,
    ]);
    return {
        users: [...users],
        characters: [...characters],
        sources: [...sources],
        spells: [...spells],
        prepared: [...prepared],
    };
}

const LOOKUP_TABLES: Record<SourceType | "class", string> = {
    class: "classes",
    domain: "domains",
    subdomain: "subdomains",
    bloodline: "bloodlines",
    patron: "patrons",
    mystery: "mysteries",
    discipline: "psychic_disciplines",
};

/** Names to this database's rule ids, any case. */
interface Rules {
    lookup: Record<SourceType | "class", Map<string, string>>;
    spellByLink: Map<string, string>;
    /** Only names that one spell has: two spells of a name cannot be told apart by it. */
    spellByName: Map<string, string>;
}

const nameKey = (name: string) => name.trim().toLowerCase();

async function loadRules(db: SQL): Promise<Rules> {
    const lookup = {} as Rules["lookup"];
    for (const [type, table] of Object.entries(LOOKUP_TABLES) as [SourceType | "class", string][]) {
        const rows = await db<{ id: string; name: string }[]>`select id, name from ${db(table)}`;
        lookup[type] = new Map(rows.map((row) => [nameKey(row.name), row.id]));
    }
    const spells = await db<{ id: string; name: string; link: string | null }[]>`select id, name, link from spells`;
    const spellByLink = new Map(spells.flatMap((spell) => (spell.link ? [[spell.link, spell.id] as const] : [])));
    const named = new Map<string, string[]>();
    for (const spell of spells) named.set(nameKey(spell.name), [...(named.get(nameKey(spell.name)) ?? []), spell.id]);
    const spellByName = new Map(
        [...named].flatMap(([name, ids]) => (ids.length === 1 ? [[name, ids[0] ?? ""] as const] : [])),
    );
    return { lookup, spellByLink, spellByName };
}

const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const LEVELS = 10;

/** Ten slot counts, each 0 to 20, whatever the Worker stored. */
function slotArray(value: unknown): number[] {
    const list = Array.isArray(value) ? value : [];
    return Array.from({ length: LEVELS }, (_, i) => {
        const n = Number(list[i]);
        return Number.isFinite(n) ? Math.max(0, Math.min(20, Math.round(n))) : 0;
    });
}

export interface ImportReport {
    usersMatched: number;
    usersCreated: number;
    charactersAdded: number;
    charactersReplaced: number;
    /** Already here from an earlier run, left as they are. */
    charactersKept: number;
    spells: number;
    prepared: number;
    sources: number;
    /** What could not go across, each left out. */
    warnings: string[];
}

/** The user for a Discord account: the one it is linked to, or a new one named as a Discord login would. */
async function userFor(tx: SQL, discordId: string, name: string): Promise<{ id: number; created: boolean }> {
    const [linked] = await tx<{ userId: number }[]>`
        select user_id as "userId" from discord_accounts where discord_id = ${discordId}`;
    if (linked) return { id: linked.userId, created: false };
    const base = name.trim() || `discord-${discordId}`;
    for (let n = 1; ; n += 1) {
        const username = n === 1 ? base : n <= 50 ? `${base}-${n}` : `discord-${discordId}`;
        const [created] = await tx<{ id: number }[]>`
            insert into users (username) values (${username}) on conflict do nothing returning id`;
        if (created) {
            await tx`insert into discord_accounts (discord_id, user_id) values (${discordId}, ${created.id})`;
            return { id: created.id, created: true };
        }
    }
}

/**
 * Copies the Worker's spellbooks into `db`, each character in its own transaction. With `dryRun`,
 * nothing is written and the report says what would be. With `replace`, characters already here
 * are written over (their spells and prepared slots replaced by the Worker's).
 */
export async function importWorker(
    db: SQL,
    data: WorkerData,
    options: { dryRun?: boolean; replace?: boolean } = {},
): Promise<ImportReport> {
    const rules = await loadRules(db);
    const report: ImportReport = {
        usersMatched: 0,
        usersCreated: 0,
        charactersAdded: 0,
        charactersReplaced: 0,
        charactersKept: 0,
        spells: 0,
        prepared: 0,
        sources: 0,
        warnings: [],
    };
    const warn = (text: string) => report.warnings.push(text);

    const spellId = (spell: { name: string; link: string | null }, where: string): string | null => {
        const id =
            (spell.link ? rules.spellByLink.get(spell.link) : undefined) ?? rules.spellByName.get(nameKey(spell.name));
        if (!id) warn(`${where}: no spell "${spell.name}"${spell.link ? ` (${spell.link})` : ""} here, left out`);
        return id ?? null;
    };

    for (const user of data.users) {
        const characters = data.characters.filter((character) => character.userId === user.id);
        // A dry run only looks: a user it would create has no id yet.
        let userId: number | null = null;
        if (options.dryRun) {
            const [linked] = await db<{ userId: number }[]>`
                select user_id as "userId" from discord_accounts where discord_id = ${user.discordId}`;
            userId = linked?.userId ?? null;
            if (linked) report.usersMatched++;
            else report.usersCreated++;
        } else {
            const found = await db.begin((tx) => userFor(tx, user.discordId, user.name));
            userId = found.id;
            if (found.created) report.usersCreated++;
            else report.usersMatched++;
        }

        for (const character of characters) {
            const where = `${user.name} / ${character.name}`;
            if (!ULID.test(character.id)) {
                warn(`${where}: the id ${character.id} is not a ULID, character left out`);
                continue;
            }
            const classId = rules.lookup.class.get(nameKey(character.className));
            if (!classId) {
                warn(`${where}: no class "${character.className}" here, character left out`);
                continue;
            }
            const [existing] = await db<{ userId: number }[]>`
                select user_id as "userId" from characters where id = ${character.id}`;
            if (existing && userId !== null && existing.userId !== userId) {
                warn(`${where}: its id belongs to someone else's character here, left out`);
                continue;
            }
            if (existing && !options.replace) {
                report.charactersKept++;
                continue;
            }

            const sources = data.sources.flatMap((src) => {
                if (src.characterId !== character.id) return [];
                const sourceId = rules.lookup[src.type].get(nameKey(src.name));
                const domainId = src.domainName ? rules.lookup.domain.get(nameKey(src.domainName)) : null;
                if (!sourceId || (src.type === "subdomain" && !domainId)) {
                    warn(
                        `${where}: no ${src.type} "${src.name}"${src.domainName ? ` (${src.domainName})` : ""} here, left out`,
                    );
                    return [];
                }
                return [
                    {
                        id: ULID.test(src.id) ? src.id : null,
                        type: src.type,
                        sourceId,
                        domainId: src.type === "subdomain" ? domainId : null,
                    },
                ];
            });
            const known = new Map<string, number>();
            for (const spell of data.spells) {
                if (spell.characterId !== character.id) continue;
                const id = spellId(spell, where);
                if (id) known.set(id, Math.max(0, Math.min(9, spell.level)));
            }
            const prepared = data.prepared.flatMap((slot) => {
                if (slot.characterId !== character.id) return [];
                const id = spellId(slot, `${where} (prepared)`);
                return id && ULID.test(slot.id)
                    ? [{ id: slot.id, spellId: id, level: Math.max(0, Math.min(9, slot.level)), cast: slot.cast }]
                    : [];
            });

            if (existing) report.charactersReplaced++;
            else report.charactersAdded++;
            report.sources += sources.length;
            report.spells += known.size;
            report.prepared += prepared.length;
            if (options.dryRun || userId === null) continue;
            const owner: number = userId;
            await db.begin(async (tx) => {
                const fields = {
                    name: character.name.trim().slice(0, 80) || "Unnamed",
                    level: Math.max(1, Math.min(20, character.level)),
                    slots: slotArray(character.slots),
                    slotsUsed: slotArray(character.slotsUsed),
                };
                await tx`
                    insert into characters (id, user_id, name, class_id, level, prepared, slots, slots_used)
                    values (${character.id}, ${owner}, ${fields.name}, ${classId}, ${fields.level},
                        ${character.prepared}, ${fields.slots}, ${fields.slotsUsed})
                    on conflict (id) do update set
                        name = excluded.name, class_id = excluded.class_id, level = excluded.level,
                        prepared = excluded.prepared, slots = excluded.slots, slots_used = excluded.slots_used,
                        updated_at = now()`;
                await tx`delete from character_sources where character_id = ${character.id}`;
                await tx`delete from character_spells where character_id = ${character.id}`;
                await tx`delete from prepared_spells where character_id = ${character.id}`;
                const sourceRows = sources.map((src) => ({
                    id: src.id ?? ulid(),
                    character_id: character.id,
                    type: src.type,
                    source_id: src.sourceId,
                    domain_id: src.domainId,
                }));
                if (sourceRows.length > 0)
                    await tx`insert into character_sources ${tx(sourceRows)} on conflict do nothing`;
                const spellRows = [...known].map(([spell_id, level]) => ({
                    character_id: character.id,
                    spell_id,
                    level,
                }));
                if (spellRows.length > 0) await tx`insert into character_spells ${tx(spellRows)}`;
                const preparedRows = prepared.map((slot) => ({
                    id: slot.id,
                    character_id: character.id,
                    spell_id: slot.spellId,
                    level: slot.level,
                    is_cast: slot.cast,
                }));
                if (preparedRows.length > 0) await tx`insert into prepared_spells ${tx(preparedRows)}`;
            });
        }
    }
    return report;
}
