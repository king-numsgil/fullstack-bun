// The one-off import of the old Worker's spellbooks (server/rules/worker-import.ts), from a
// stand-in Worker database: its tables (the columns the import reads) in a `worker` schema of a
// second test database, with ids of its own. The target has the small codex.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { SQL } from "bun";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import { importWorker, readWorker } from "@/server/rules/worker-import.ts";
import { smallCodex } from "./rules-codex.ts";

let target: TestDatabase;
let workerDb: TestDatabase;
/** One connection to the stand-in Worker database, with its search_path on the `worker` schema. */
let worker: Awaited<ReturnType<SQL["reserve"]>>;

const CHARACTER = "01JA0000000000000000000001";
const OTHER = "01JA0000000000000000000002";

beforeAll(async () => {
    target = await createTestDatabase();
    await importRules(target.db, buildRows(smallCodex()).rows);
    // A user already here, who logged in with Discord before the import.
    const [known] = await target.db<{ id: number }[]>`insert into users (username) values ('known') returning id`;
    await target.db`insert into discord_accounts (discord_id, user_id) values ('222', ${known?.id ?? 0})`;

    workerDb = await createTestDatabase();
    worker = await workerDb.db.reserve();
    await worker.unsafe(`
        create schema worker;
        set search_path to worker;
        create table users (id text primary key, name text not null, created_at timestamp not null default now());
        create table accounts (id text primary key, account_id text not null, provider_id text not null, user_id text not null);
        create table classes (id text primary key, name text not null);
        create table domains (id text primary key, name text not null);
        create table subdomains (id text primary key, name text not null);
        create table bloodlines (id text primary key, name text not null);
        create table patrons (id text primary key, name text not null);
        create table mysteries (id text primary key, name text not null);
        create table psychic_disciplines (id text primary key, name text not null);
        create table spells (id text primary key, name text not null, link text);
        create table characters (id text primary key, user_id text not null, name text not null, class_id text not null,
            level smallint not null, prepared boolean not null, slots jsonb not null, slots_used jsonb not null,
            created_at timestamp not null default now());
        create table character_sources (id text primary key, character_id text not null, type text not null,
            source_id text not null, domain_id text);
        create table character_spells (character_id text not null, spell_id text not null, level smallint not null);
        create table prepared_spells (id text primary key, character_id text not null, spell_id text not null,
            level smallint not null, "cast" boolean not null default false);

        insert into users (id, name) values ('u1', 'Ezren'), ('u2', 'Known Elsewhere'), ('u3', 'No Discord');
        insert into accounts values ('a1', '111', 'discord', 'u1'), ('a2', '222', 'discord', 'u2'),
            ('a3', 'x', 'credential', 'u3');
        insert into classes values ('W1', 'Wizard'), ('W2', 'Alchemist');
        insert into domains values ('D1', 'Air');
        insert into subdomains values ('S1', 'Cloud');
        insert into bloodlines values ('B1', 'Arcane'), ('B2', 'Nowhere');
        -- Fireball by its link, Gate by its name (no link), and one this codex lacks.
        insert into spells values ('P1', 'Fireball', 'https://aonprd.com/SpellDisplay.aspx?ItemName=Fireball'),
            ('P2', 'GATE', null), ('P3', 'Lost Spell', 'https://aonprd.com/SpellDisplay.aspx?ItemName=Lost');
        insert into characters (id, user_id, name, class_id, level, prepared, slots, slots_used) values
            ('${CHARACTER}', 'u1', 'Ezren', 'W1', 9, true, '[4,5,4,3,2,1,0,0,0,0]', '[0,0,0,0,0,0,0,0,0,0]'),
            ('${OTHER}', 'u2', 'Brewer', 'W2', 3, true, '[0,0,0,0,0,0,0,0,0,0]', '[0,0,0,0,0,0,0,0,0,0]'),
            ('01JA0000000000000000000003', 'u3', 'Unlinked', 'W1', 1, true, '[]', '[]');
        insert into character_sources values ('01JA00000000000000000000S1', '${CHARACTER}', 'domain', 'D1', null),
            ('01JA00000000000000000000S2', '${CHARACTER}', 'subdomain', 'S1', 'D1'),
            ('01JA00000000000000000000S3', '${CHARACTER}', 'bloodline', 'B2', null);
        insert into character_spells values ('${CHARACTER}', 'P1', 3), ('${CHARACTER}', 'P2', 9), ('${CHARACTER}', 'P3', 1);
        insert into prepared_spells values ('01JA00000000000000000000P1', '${CHARACTER}', 'P1', 3, true),
            ('01JA00000000000000000000P2', '${CHARACTER}', 'P1', 4, false);
    `);
}, 30_000);

afterAll(async () => {
    worker.release();
    await workerDb.drop();
    await target.drop();
});

const count = async (table: string) =>
    (await target.db<{ n: number }[]>`select count(*)::int as n from ${target.db(table)}`)[0]?.n;

test("a dry run reads everything and writes nothing", async () => {
    const report = await importWorker(target.db, await readWorker(worker), { dryRun: true });
    expect(report).toMatchObject({ usersMatched: 1, usersCreated: 1, charactersAdded: 1, spells: 2, prepared: 2 });
    expect(await count("characters")).toBe(0);
    expect(await count("discord_accounts")).toBe(1);
});

test("characters come across with their spells, slots and sources; what is missing here is reported", async () => {
    const report = await importWorker(target.db, await readWorker(worker));
    expect(report).toMatchObject({
        usersMatched: 1,
        usersCreated: 1,
        // Brewer is an alchemist, a class the small codex does not have.
        charactersAdded: 1,
        spells: 2,
        prepared: 2,
        sources: 2,
    });
    expect(report.warnings).toEqual([
        'Ezren / Ezren: no bloodline "Nowhere" here, left out',
        'Ezren / Ezren: no spell "Lost Spell" (https://aonprd.com/SpellDisplay.aspx?ItemName=Lost) here, left out',
        'Known Elsewhere / Brewer: no class "Alchemist" here, character left out',
    ]);

    // The Worker's user with no account here gets one, named as a Discord login would.
    const [user] = await target.db<{ username: string }[]>`
        select users.username from users join discord_accounts on discord_accounts.user_id = users.id
        where discord_accounts.discord_id = '111'`;
    expect(user?.username).toBe("Ezren");
    const [character] = await target.db<{ userId: number; classId: string; level: number; slots: number[] }[]>`
        select user_id as "userId", class_id as "classId", level, slots from characters where id = ${CHARACTER}`;
    expect(character).toMatchObject({ classId: "class:wizard", level: 9, slots: [4, 5, 4, 3, 2, 1, 0, 0, 0, 0] });
    expect(
        await target.db`select spell_id, level from character_spells where character_id = ${CHARACTER} order by spell_id`,
    ).toEqual([
        { spell_id: "spell:fireball", level: 3 },
        { spell_id: "spell:gate", level: 9 },
    ]);
    expect(
        await target.db`select type, source_id, domain_id from character_sources where character_id = ${CHARACTER} order by type`,
    ).toEqual([
        { type: "domain", source_id: "domain:air", domain_id: null },
        { type: "subdomain", source_id: "subdomain:cloud", domain_id: "domain:air" },
    ]);
    expect(await target.db`select level, is_cast from prepared_spells order by level`).toEqual([
        { level: 3, is_cast: true },
        { level: 4, is_cast: false },
    ]);
});

test("a second run keeps what is here; --replace writes over it", async () => {
    await target.db`update characters set name = 'Renamed here' where id = ${CHARACTER}`;
    const again = await importWorker(target.db, await readWorker(worker));
    expect(again).toMatchObject({ usersCreated: 0, usersMatched: 2, charactersAdded: 0, charactersKept: 1 });
    expect((await target.db`select name from characters where id = ${CHARACTER}`)[0]).toEqual({ name: "Renamed here" });

    const replaced = await importWorker(target.db, await readWorker(worker), { replace: true });
    expect(replaced).toMatchObject({ charactersReplaced: 1 });
    expect((await target.db`select name from characters where id = ${CHARACTER}`)[0]).toEqual({ name: "Ezren" });
    expect(await count("prepared_spells")).toBe(2);
});

test("one Discord account only", async () => {
    const data = await readWorker(worker, "111");
    expect(data.users.map((user) => user.name)).toEqual(["Ezren"]);
    expect(data.characters.map((character) => character.name)).toEqual(["Ezren"]);
});
