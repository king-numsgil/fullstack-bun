// Characters and their spellbooks, ported from the Worker (worker/routes/characters.ts there).
// Only a character's owner sees or changes it: anyone else gets NOT_FOUND.
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { ulid, ulidSchema } from "../ulid.ts";
import {
    checkSources,
    grantedSpells,
    loadSources,
    normalizeSources,
    sourceInput,
    type CharacterSource,
    type GrantedSpell,
    type SourceInput,
} from "./character-sources.ts";

/** Spell levels 0 to 9: slot arrays always have ten entries. */
const LEVELS = 10;
const emptySlots = (): number[] => Array<number>(LEVELS).fill(0);

export const characterId = ulidSchema.describe("The character's id");
export const spellLevel = z.number().int().min(0).max(9);
const slots = z.array(z.number().int().min(0).max(20)).length(LEVELS);
const ruleId = z.string().min(1).max(100);

/** A new character's fields. */
export const characterFields = z.object({
    name: z.string().trim().min(1).max(80),
    classId: ruleId.describe("The casting class: class:wizard"),
    level: z.number().int().min(1).max(20),
    prepared: z.boolean().describe("Prepares spells (wizard, cleric...), or casts spontaneously (sorcerer...)"),
    slots: slots.optional().describe("Slots per day for spell levels 0 to 9"),
    /** Domains, bloodlines...: the whole list (it replaces the current one on update). */
    sources: z.array(sourceInput).max(20).optional(),
});
export type CharacterFields = z.output<typeof characterFields>;

/** What an update may change: any field, and the slots spent today. */
export const characterChanges = characterFields.partial().extend({
    slotsUsed: slots.optional().describe("Slots spent today, for spell levels 0 to 9"),
});
export type CharacterChanges = z.output<typeof characterChanges>;

export interface CharacterSummary {
    id: string;
    name: string;
    classId: string;
    className: string;
    level: number;
    prepared: boolean;
}

export interface CharacterDetail extends CharacterSummary {
    slots: number[];
    slotsUsed: number[];
    sources: CharacterSource[];
    /** Spells known, or the spellbook, at the level the character casts them. */
    spells: { id: string; name: string; level: number; school: string | null }[];
    /** Today's prepared slots, one per slot. */
    preparedSpells: { id: string; spellId: string; name: string; level: number; cast: boolean }[];
}

/** The tag of a user's list of characters. */
export const userCharactersTag = (userId: number): string => `characters:user:${userId}`;
/** The tag of one character: its detail and granted spells. */
export const characterTag = (id: string): string => `character:${id}`;

const notFound = (id: string) => new RpcError("NOT_FOUND", `No character ${id}`);

interface CharacterRow {
    id: string;
    level: number;
    slots: number[];
}

/** The caller's character, or NOT_FOUND (also when it is someone else's). */
async function owned(db: SQL, user: SessionUser, id: string): Promise<CharacterRow> {
    const [row] = await db<CharacterRow[]>`
        select id, level, slots from characters where id = ${id} and user_id = ${user.id}`;
    if (!row) throw notFound(id);
    return row;
}

async function checkClass(db: SQL, classId: string): Promise<void> {
    const [row] = await db`select 1 from classes where id = ${classId}`;
    if (!row) throw new RpcError("INVALID_INPUT", `No class ${classId}`);
}

async function checkSpell(db: SQL, spellId: string): Promise<void> {
    const [row] = await db`select 1 from spells where id = ${spellId}`;
    if (!row) throw new RpcError("NOT_FOUND", `No spell ${spellId}`);
}

async function writeSources(db: SQL, id: string, sources: SourceInput[]): Promise<void> {
    await db`delete from character_sources where character_id = ${id}`;
    const rows = normalizeSources(sources).map((src) => ({
        id: ulid(),
        character_id: id,
        type: src.type,
        source_id: src.sourceId,
        domain_id: src.domainId,
    }));
    if (rows.length > 0) {
        await db`insert into character_sources ${db(rows)}`;
    }
}

/** Marks the character changed: its detail's `updated_at`. */
const touch = (db: SQL, id: string) => db`update characters set updated_at = now() where id = ${id}`;

export const characters = {
    /** The caller's characters, by name. */
    async list(db: SQL, user: SessionUser): Promise<CharacterSummary[]> {
        const rows = await db<CharacterSummary[]>`
            select characters.id, characters.name, characters.class_id as "classId", classes.name as "className",
                characters.level, characters.prepared
            from characters join classes on classes.id = characters.class_id
            where characters.user_id = ${user.id}
            order by lower(characters.name), characters.id`;
        return [...rows];
    },

    /** A character with its sources, known spells and prepared slots. */
    async get(db: SQL, user: SessionUser, id: string): Promise<CharacterDetail> {
        const [row] = await db<(CharacterSummary & { slots: number[]; slotsUsed: number[] })[]>`
            select characters.id, characters.name, characters.class_id as "classId", classes.name as "className",
                characters.level, characters.prepared, characters.slots, characters.slots_used as "slotsUsed"
            from characters join classes on classes.id = characters.class_id
            where characters.id = ${id} and characters.user_id = ${user.id}`;
        if (!row) throw notFound(id);
        const [known, prepared, sources] = await Promise.all([
            db<CharacterDetail["spells"]>`
                select spells.id, spells.name, x.level, schools.name as school
                from character_spells x
                join spells on spells.id = x.spell_id
                left join schools on schools.id = spells.school_id
                where x.character_id = ${id}
                order by x.level, spells.name`,
            db<CharacterDetail["preparedSpells"]>`
                select x.id, x.spell_id as "spellId", spells.name, x.level, x.is_cast as cast
                from prepared_spells x join spells on spells.id = x.spell_id
                where x.character_id = ${id}
                order by x.level, spells.name, x.id`,
            loadSources(db, id),
        ]);
        return { ...row, sources, spells: [...known], preparedSpells: [...prepared] };
    },

    /** The spells the character's domains, bloodlines... grant at its current level. */
    async granted(db: SQL, user: SessionUser, id: string): Promise<GrantedSpell[]> {
        const character = await owned(db, user, id);
        return grantedSpells(db, character, await loadSources(db, id));
    },

    async create(db: SQL, user: SessionUser, fields: CharacterFields): Promise<CharacterDetail> {
        await checkClass(db, fields.classId);
        await checkSources(db, fields.sources ?? []);
        const id = ulid();
        await db.begin(async (tx) => {
            await tx`
                insert into characters (id, user_id, name, class_id, level, prepared, slots, slots_used)
                values (${id}, ${user.id}, ${fields.name}, ${fields.classId}, ${fields.level}, ${fields.prepared},
                    ${fields.slots ?? emptySlots()}, ${emptySlots()})`;
            await writeSources(tx, id, fields.sources ?? []);
        });
        return characters.get(db, user, id);
    },

    /** Changes the given fields; `sources`, when given, replaces the whole list. */
    async update(db: SQL, user: SessionUser, id: string, changes: CharacterChanges): Promise<CharacterDetail> {
        await owned(db, user, id);
        if (changes.classId !== undefined) await checkClass(db, changes.classId);
        if (changes.sources) await checkSources(db, changes.sources);
        await db.begin(async (tx) => {
            await tx`
                update characters set
                    name = coalesce(${changes.name ?? null}, name),
                    class_id = coalesce(${changes.classId ?? null}, class_id),
                    level = coalesce(${changes.level ?? null}::smallint, level),
                    prepared = coalesce(${changes.prepared ?? null}::boolean, prepared),
                    slots = coalesce(${changes.slots ?? null}::jsonb, slots),
                    slots_used = coalesce(${changes.slotsUsed ?? null}::jsonb, slots_used),
                    updated_at = now()
                where id = ${id}`;
            if (changes.sources) await writeSources(tx, id, changes.sources);
        });
        return characters.get(db, user, id);
    },

    async remove(db: SQL, user: SessionUser, id: string): Promise<void> {
        const removed = await db`delete from characters where id = ${id} and user_id = ${user.id}`;
        if (removed.count === 0) throw notFound(id);
    },

    /** A new day: every prepared slot and spontaneous slot is available again. */
    async rest(db: SQL, user: SessionUser, id: string): Promise<CharacterDetail> {
        await owned(db, user, id);
        await db.begin(async (tx) => {
            await tx`update characters set slots_used = ${emptySlots()}, updated_at = now() where id = ${id}`;
            await tx`update prepared_spells set is_cast = false where character_id = ${id}`;
        });
        return characters.get(db, user, id);
    },

    /** Adds a spell to the spellbook or spells known, or changes the level it is cast at. */
    async setSpell(db: SQL, user: SessionUser, id: string, spellId: string, level: number): Promise<CharacterDetail> {
        await owned(db, user, id);
        await checkSpell(db, spellId);
        await db`
            insert into character_spells (character_id, spell_id, level) values (${id}, ${spellId}, ${level})
            on conflict (character_id, spell_id) do update set level = excluded.level`;
        await touch(db, id);
        return characters.get(db, user, id);
    },

    async removeSpell(db: SQL, user: SessionUser, id: string, spellId: string): Promise<CharacterDetail> {
        await owned(db, user, id);
        await db`delete from character_spells where character_id = ${id} and spell_id = ${spellId}`;
        await touch(db, id);
        return characters.get(db, user, id);
    },

    /** Prepares a spell in one slot, of its level or higher. */
    async prepare(db: SQL, user: SessionUser, id: string, spellId: string, level: number): Promise<CharacterDetail> {
        await owned(db, user, id);
        await checkSpell(db, spellId);
        await db`
            insert into prepared_spells (id, character_id, spell_id, level)
            values (${ulid()}, ${id}, ${spellId}, ${level})`;
        await touch(db, id);
        return characters.get(db, user, id);
    },

    /** Marks a prepared slot cast, or not. */
    async cast(db: SQL, user: SessionUser, id: string, preparedId: string, cast: boolean): Promise<CharacterDetail> {
        await owned(db, user, id);
        const changed = await db`
            update prepared_spells set is_cast = ${cast} where id = ${preparedId} and character_id = ${id}`;
        if (changed.count === 0) throw new RpcError("NOT_FOUND", `No prepared slot ${preparedId}`);
        await touch(db, id);
        return characters.get(db, user, id);
    },

    async unprepare(db: SQL, user: SessionUser, id: string, preparedId: string): Promise<CharacterDetail> {
        await owned(db, user, id);
        const removed = await db`delete from prepared_spells where id = ${preparedId} and character_id = ${id}`;
        if (removed.count === 0) throw new RpcError("NOT_FOUND", `No prepared slot ${preparedId}`);
        await touch(db, id);
        return characters.get(db, user, id);
    },
};
