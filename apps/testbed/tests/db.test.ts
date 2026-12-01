// Migrations and test databases, against the local Postgres.
import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { migrate } from "@numsgil/framework/db/migrate.ts";

const databases: TestDatabase[] = [];
const folders: string[] = [];

async function database(): Promise<TestDatabase> {
    const created = await createTestDatabase();
    databases.push(created);
    return created;
}

/** A throwaway migrations folder holding `files` (name → SQL). */
async function migrations(files: Record<string, string>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "fullstack-bun-migrations-"));
    folders.push(dir);
    for (const [name, sql] of Object.entries(files)) {
        await Bun.write(join(dir, name), sql);
    }
    return dir;
}

afterAll(async () => {
    for (const created of databases) {
        await created.drop();
    }
    for (const dir of folders) {
        await rm(dir, { recursive: true, force: true });
    }
});

test("test databases come with the app's migrations, and keep their data apart", async () => {
    const [a, b] = [await database(), await database()];
    const applied = await a.db<{ name: string }[]>`select name from _migrations`;
    expect(applied.map((row) => row.name)).toContain("0001_create_todos.sql");

    await a.db`insert into todos (title) values (${"only in a"})`;
    const [inA] = await a.db<{ n: number }[]>`select count(*)::int as n from todos`;
    const [inB] = await b.db<{ n: number }[]>`select count(*)::int as n from todos`;
    expect(inA?.n).toBe(1);
    expect(inB?.n).toBe(0);
});

test("migrations run in the order of their numbers, each once", async () => {
    const { db } = await database();
    const dir = await migrations({
        "0010_fill.sql": "insert into steps (name) values ('ten');",
        "0002_create.sql": "create table steps (name text not null);",
        "0001_noop.sql": "select 1;",
    });
    expect(await migrate(db, dir)).toEqual(["0001_noop.sql", "0002_create.sql", "0010_fill.sql"]);
    expect(await migrate(db, dir)).toEqual([]);
    const rows = await db<{ name: string }[]>`select name from steps`;
    expect(rows.map((row) => row.name)).toEqual(["ten"]);
});

test("a failing migration leaves nothing half-applied, and keeps the ones before it", async () => {
    const { db } = await database();
    const dir = await migrations({
        "0001_good.sql": "create table good (id int);",
        "0002_bad.sql": "create table half (id int);\nselect no_such_column from good;",
    });
    await expect(migrate(db, dir)).rejects.toThrow("no_such_column");
    const tables = await db<{ name: string }[]>`
        select table_name as name from information_schema.tables where table_name in ('good', 'half')`;
    expect(tables.map((row) => row.name)).toEqual(["good"]);
    const applied = (await db<{ name: string }[]>`select name from _migrations`).map((row) => row.name);
    expect(applied).toContain("0001_good.sql");
    expect(applied).not.toContain("0002_bad.sql");
});

test("misnamed migration files and repeated numbers are refused", async () => {
    const { db } = await database();
    const misnamed = await migrations({ "create_todos.sql": "select 1;" });
    await expect(migrate(db, misnamed)).rejects.toThrow("named like 0001_create_todos.sql");
    const repeated = await migrations({ "0001_a.sql": "select 1;", "1_b.sql": "select 1;" });
    await expect(migrate(db, repeated)).rejects.toThrow("have the same number");
});
