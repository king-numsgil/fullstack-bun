#!/usr/bin/env bun
// Migrations: plain .sql files in db/migrations/, applied in order, each once.
// `bun run migrate` applies them to DATABASE_URL (production, at deploy time); the
// dev server and the test databases apply them by themselves.
import { SQL } from "bun";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { appRoot } from "../app-root.ts";

const MIGRATION_FILE = /^(\d+)_[\w-]+\.sql$/;
/** Key of the advisory lock that keeps two processes from migrating one database at once. */
const LOCK_KEY = 4_815_162_342;

/** The migration files of `dir`, in order. Throws on a misnamed file or a repeated number. */
async function migrationFiles(dir: string): Promise<string[]> {
    let names: string[];
    try {
        names = (await readdir(dir)).filter((name) => name.endsWith(".sql"));
    } catch {
        return [];
    }
    const numbered = names.map((name) => {
        const match = MIGRATION_FILE.exec(name);
        if (!match) {
            throw new Error(`${join(dir, name)}: migrations are named like 0001_create_todos.sql.`);
        }
        return { name, number: Number(match[1]) };
    });
    numbered.sort((a, b) => a.number - b.number);
    for (let i = 1; i < numbered.length; i++) {
        const [previous, current] = [numbered[i - 1], numbered[i]];
        if (previous && current && previous.number === current.number) {
            throw new Error(`${dir}: ${previous.name} and ${current.name} have the same number.`);
        }
    }
    return numbered.map(({ name }) => name);
}

/** The framework's own migrations (users, sessions, OAuth), recorded as `framework/<file>`. */
const FRAMEWORK_MIGRATIONS = join(import.meta.dir, "migrations");
const FRAMEWORK_PREFIX = "framework/";

/** Applies the files of `folder` not yet recorded (as `prefix + file`); resolves with those it applied. */
async function applyFolder(db: SQL, folder: string, prefix: string): Promise<string[]> {
    const applied: string[] = [];
    for (const file of await migrationFiles(folder)) {
        const name = prefix + file;
        const ran = await db.begin(async (tx) => {
            // A second process migrating the same database waits here, then skips
            // what the first one applied.
            await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
            const [done] = await tx<{ name: string }[]>`select name from _migrations where name = ${name}`;
            if (done) {
                return false;
            }
            await tx.unsafe(await Bun.file(join(folder, file)).text());
            await tx`insert into _migrations (name) values (${name})`;
            return true;
        });
        if (ran) {
            applied.push(name);
        }
    }
    return applied;
}

/**
 * Applies the migrations the database has not run yet: first the framework's own (the
 * auth tables: users, passwords, sessions, OAuth grants), recorded as `framework/0001_auth.sql`
 * and so on, then the app's, from `dir` (relative to the app's folder, default
 * `db/migrations`), in the order of their numbers (0001_create_todos.sql, 0002_...). An app's
 * migrations can therefore reference `users` from their first one.
 *
 * Each runs in its own transaction, together with its record in the `_migrations` table: a
 * failing migration leaves nothing half-applied, and the ones before it stay. Resolves with
 * the names it applied.
 *
 * Forward-only: to undo a migration, write another. Never edit one that has run
 * anywhere, since it will not run again there. A statement that cannot run inside a
 * transaction (`create index concurrently`) cannot be in a migration.
 */
export async function migrate(db: SQL, dir = "db/migrations"): Promise<string[]> {
    await db`create table if not exists _migrations (
        name text primary key,
        applied_at timestamptz not null default now()
    )`;
    return [
        ...(await applyFolder(db, FRAMEWORK_MIGRATIONS, FRAMEWORK_PREFIX)),
        ...(await applyFolder(db, resolve(appRoot(), dir), "")),
    ];
}

if (import.meta.main) {
    const url = process.env.DATABASE_URL;
    if (!url) {
        console.error("DATABASE_URL is not set. (In development, the dev server migrates its own database.)");
        process.exit(1);
    }
    const db = new SQL(url, { max: 1 });
    const applied = await migrate(db);
    console.log(applied.length > 0 ? `migrated: ${applied.join(", ")}` : "migrations: up to date");
    await db.close();
}
