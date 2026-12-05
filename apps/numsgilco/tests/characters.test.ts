// Characters and spellbooks (app/routes/api/(authed)/characters/) over HTTP: owners only, the
// spellbook and prepared slots, rest, and the spells sources grant. The rules are the small
// codex (rules-codex.ts), with the Cloud subdomain replacing the Air domain's 3rd-level spell.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import type { GrantedSpell } from "@/server/rules/character-sources.ts";
import type { CharacterDetail, CharacterSummary } from "@/server/rules/characters.ts";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import type { SearchResults } from "@/server/search.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";
import { group, smallCodex } from "./rules-codex.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let other: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    const codex = smallCodex();
    for (const subdomain of codex.subdomains) {
        subdomain.replacementSpells = [group(3, "gate", ["spell:gate", "Gate"])];
    }
    await importRules(database.db, buildRows(codex).rows);
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    [owner, other] = await Promise.all([signUp(server.url), signUp(server.url)]);
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

/** Calls `key` as `user`, expecting a 200, and returns the answer. */
async function ok<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (response.status !== 200) {
        throw new Error(`${key} answered ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as T;
}

const status = async (user: TestUser | null, key: string, input?: unknown) =>
    (await call(server.url, user, key, input)).status;

const slots = (...counts: number[]) => [...counts, ...Array<number>(10 - counts.length).fill(0)];

function wizard(user = owner, name = "Ezren"): Promise<CharacterDetail> {
    return ok<CharacterDetail>(user, "characters.create", {
        name,
        classId: "class:wizard",
        level: 7,
        prepared: true,
        slots: slots(4, 4, 3, 2, 1),
    });
}

test("characters need an account", async () => {
    expect(await status(null, "characters.list")).toBe(401);
    expect(
        await status(null, "characters.create", { name: "X", classId: "class:wizard", level: 1, prepared: true }),
    ).toBe(401);
});

test("the command palette finds rules for anyone, and characters for their owner only", async () => {
    await wizard(owner, "Seelah of the Gate");
    const found = async (user: TestUser | null, text: string) => {
        const response = await call(server.url, user, "search", { text });
        expect(response.status).toBe(200);
        return (await response.json()) as SearchResults;
    };

    // Rules are public. Names that start with the text come before the rest, shortest first.
    const visitor = await found(null, "gate");
    expect(visitor.spells.map((spell) => spell.name)).toEqual(["Gate"]);
    expect(visitor.characters).toEqual([]);
    expect((await found(null, "e")).spells.map((spell) => spell.name)).toEqual([
        "Elemental Body IV",
        "Gate",
        "Fireball",
    ]);
    expect((await found(null, "focus")).feats).toEqual([
        { id: "feat:weapon-focus", name: "Weapon Focus", types: expect.any(Array) },
    ]);

    expect((await found(owner, "gate")).characters).toEqual([
        expect.objectContaining({ name: "Seelah of the Gate", className: "Wizard", level: 7 }),
    ]);
    expect((await found(other, "gate")).characters).toEqual([]);
    expect(await status(null, "search", { text: "  " })).toBe(400);
});

test("a character is its owner's alone", async () => {
    const ezren = await wizard();
    expect(ezren).toMatchObject({
        name: "Ezren",
        className: "Wizard",
        level: 7,
        slots: slots(4, 4, 3, 2, 1),
        slotsUsed: slots(),
        sources: [],
        spells: [],
        preparedSpells: [],
    });
    const list = await ok<CharacterSummary[]>(owner, "characters.list");
    expect(list.map((character) => character.name)).toContain("Ezren");
    expect(await ok<CharacterSummary[]>(other, "characters.list")).toEqual([]);

    for (const [key, input] of [
        ["characters.get", { id: ezren.id }],
        ["characters.granted", { id: ezren.id }],
        ["characters.update", { id: ezren.id, name: "Mine now" }],
        ["characters.rest", { id: ezren.id }],
        ["characters.spells.set", { id: ezren.id, spellId: "spell:fireball", level: 3 }],
        ["characters.remove", { id: ezren.id }],
    ] as const) {
        expect(await status(other, key, input)).toBe(404);
    }
    expect((await ok<CharacterDetail>(owner, "characters.get", { id: ezren.id })).name).toBe("Ezren");
});

test("an update changes what it names, and checks classes and sources", async () => {
    const ezren = await wizard(owner, "Updated");
    const changed = await ok<CharacterDetail>(owner, "characters.update", {
        id: ezren.id,
        level: 8,
        slotsUsed: slots(1, 2),
    });
    expect(changed).toMatchObject({ name: "Updated", level: 8, slots: ezren.slots, slotsUsed: slots(1, 2) });

    const bad = (input: object) => status(owner, "characters.update", { id: ezren.id, ...input });
    expect(await bad({ classId: "class:nobody" })).toBe(400);
    expect(await bad({ sources: [{ type: "domain", sourceId: "domain:nowhere" }] })).toBe(400);
    expect(await bad({ sources: [{ type: "subdomain", sourceId: "subdomain:cloud" }] })).toBe(400);
    expect(await bad({ sources: [{ type: "bloodline", sourceId: "domain:air" }] })).toBe(400);
    expect(await bad({ slots: [1, 2, 3] })).toBe(400);

    // Sources replace the whole list; the same one twice is once.
    const withSources = await ok<CharacterDetail>(owner, "characters.update", {
        id: ezren.id,
        sources: [
            { type: "domain", sourceId: "domain:air" },
            { type: "domain", sourceId: "domain:air" },
            { type: "subdomain", sourceId: "subdomain:cloud", domainId: "domain:air" },
        ],
    });
    expect(withSources.sources.map((src) => [src.type, src.name, src.domainName])).toEqual([
        ["domain", "Air", null],
        ["subdomain", "Cloud", "Air"],
    ]);
    const replaced = await ok<CharacterDetail>(owner, "characters.update", {
        id: ezren.id,
        sources: [{ type: "bloodline", sourceId: "bloodline:arcane" }],
    });
    expect(replaced.sources.map((src) => src.name)).toEqual(["Arcane"]);

    await ok(owner, "characters.remove", { id: ezren.id });
    expect(await status(owner, "characters.get", { id: ezren.id })).toBe(404);
});

test("the spellbook, prepared slots, casting and rest", async () => {
    const { id } = await wizard(owner, "Spellbook");
    await ok(owner, "characters.spells.set", { id, spellId: "spell:fireball", level: 3 });
    let book = await ok<CharacterDetail>(owner, "characters.spells.set", { id, spellId: "spell:gate", level: 9 });
    expect(book.spells.map((spell) => [spell.name, spell.level, spell.school])).toEqual([
        ["Fireball", 3, "Evocation"],
        ["Gate", 9, "Conjuration"],
    ]);
    book = await ok<CharacterDetail>(owner, "characters.spells.set", { id, spellId: "spell:gate", level: 4 });
    expect(book.spells.map((spell) => spell.level)).toEqual([3, 4]);
    book = await ok<CharacterDetail>(owner, "characters.spells.remove", { id, spellId: "spell:gate" });
    expect(book.spells.map((spell) => spell.name)).toEqual(["Fireball"]);
    expect(await status(owner, "characters.spells.set", { id, spellId: "spell:nothing", level: 1 })).toBe(404);

    // The same spell in two slots, one of them higher.
    await ok(owner, "characters.prepared.add", { id, spellId: "spell:fireball", level: 3 });
    book = await ok<CharacterDetail>(owner, "characters.prepared.add", { id, spellId: "spell:fireball", level: 4 });
    expect(book.preparedSpells.map((slot) => [slot.name, slot.level, slot.cast])).toEqual([
        ["Fireball", 3, false],
        ["Fireball", 4, false],
    ]);
    const [first, second] = book.preparedSpells;
    if (!first || !second) throw new Error("Two slots expected");
    book = await ok<CharacterDetail>(owner, "characters.prepared.cast", { id, preparedId: first.id, cast: true });
    expect(book.preparedSpells.map((slot) => slot.cast)).toEqual([true, false]);
    await ok(owner, "characters.update", { id, slotsUsed: slots(0, 1) });

    book = await ok<CharacterDetail>(owner, "characters.rest", { id });
    expect(book.preparedSpells.map((slot) => slot.cast)).toEqual([false, false]);
    expect(book.slotsUsed).toEqual(slots());

    book = await ok<CharacterDetail>(owner, "characters.prepared.remove", { id, preparedId: second.id });
    expect(book.preparedSpells).toHaveLength(1);
    expect(await status(owner, "characters.prepared.remove", { id, preparedId: second.id })).toBe(404);
});

test("granted spells follow the sources, the level and the highest slot", async () => {
    const create = (fields: object) =>
        ok<CharacterDetail>(owner, "characters.create", { name: "Granted", prepared: false, ...fields });
    const granted = (id: string) => ok<GrantedSpell[]>(owner, "characters.granted", { id });
    const summary = (list: GrantedSpell[]) => list.map((spell) => [spell.name, spell.level, ...spell.sources]);

    // A subdomain: its domain's list, with its replacement at 3rd level.
    const cleric = await create({
        classId: "class:wizard",
        level: 15,
        sources: [{ type: "subdomain", sourceId: "subdomain:cloud", domainId: "domain:air" }],
    });
    expect(summary(await granted(cleric.id))).toEqual([
        ["Gate", 3, "Cloud subdomain"],
        ["Elemental Body IV", 8, "Cloud subdomain"],
    ]);
    expect((await granted(cleric.id))[1]?.notes).toEqual(["air only"]);
    // Slots up to 3rd level: nothing above it.
    await ok(owner, "characters.update", { id: cleric.id, slots: slots(3, 3, 2, 1) });
    expect(summary(await granted(cleric.id))).toEqual([["Gate", 3, "Cloud subdomain"]]);

    // Class levels: the bloodline grants Fireball at 7, the mystery at 6 and again at 8.
    const sorcerer = await create({
        classId: "class:wizard",
        level: 6,
        sources: [
            { type: "bloodline", sourceId: "bloodline:arcane" },
            { type: "mystery", sourceId: "mystery:flame" },
            { type: "domain", sourceId: "domain:air" },
        ],
    });
    expect(summary(await granted(sorcerer.id))).toEqual([
        ["Fireball", 3, "Air domain", "Flame mystery"],
        ["Elemental Body IV", 8, "Air domain"],
    ]);
    await ok(owner, "characters.update", { id: sorcerer.id, level: 8 });
    expect(summary(await granted(sorcerer.id))).toEqual([
        // Sources in the order they load: by type, then name.
        ["Fireball", 3, "Arcane bloodline", "Air domain", "Flame mystery"],
        ["Fireball", 4, "Flame mystery"],
        ["Elemental Body IV", 8, "Air domain"],
    ]);
});

test("a re-import cannot remove a spell a spellbook holds", async () => {
    const { id } = await wizard(owner, "Keeper");
    await ok(owner, "characters.spells.set", { id, spellId: "spell:elemental-body-iv", level: 8 });
    const codex = smallCodex();
    codex.spells = codex.spells.filter((spell) => spell.key !== "spell:elemental-body-iv");
    for (const domain of codex.domains) domain.spells = domain.spells.filter((entry) => entry.level !== 8);
    await expect(importRules(database.db, buildRows(codex).rows)).rejects.toThrow("character_spells");
    // Nothing was written: the import is one transaction.
    expect(await database.db`select 1 from spells where id = 'spell:elemental-body-iv'`).toHaveLength(1);
});
