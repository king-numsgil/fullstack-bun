// Test databases: one per test file, copied from a template with every migration applied.
import { SQL } from "bun";
import { checkDatabaseName, startLocalPostgres, type LocalPostgres } from "./local.ts";
import { migrate } from "./migrate.ts";

const TEMPLATE = "test_template";

interface Cluster {
    local: LocalPostgres;
    /** Connected to the "postgres" database, to create and drop the others. */
    admin: SQL;
}

let cluster: Promise<Cluster> | undefined;

async function prepare(): Promise<Cluster> {
    const local = await startLocalPostgres();
    const admin = new SQL(local.url("postgres"), { max: 1 });
    // Every test_ database is left over from a run that stopped before dropping it.
    const stale = await admin<{ datname: string }[]>`
        select datname from pg_database where starts_with(datname, 'test_')`;
    for (const { datname } of stale) {
        await admin.unsafe(`drop database ${checkDatabaseName(datname)} with (force)`);
    }
    await admin.unsafe(`create database ${TEMPLATE}`);
    const template = new SQL(local.url(TEMPLATE), { max: 1 });
    try {
        await migrate(template);
    } finally {
        // A database with open connections cannot be copied.
        await template.close();
    }
    return { local, admin };
}

/**
 * Starts the local Postgres (or reuses the dev server's) and migrates the template that
 * test databases are copied from. Runs once per test run, before the first test file
 * (tests/setup.ts); createTestDatabase() would otherwise do it on its first call.
 */
export async function prepareTestDatabases(): Promise<void> {
    cluster ??= prepare();
    await cluster;
}

export interface TestDatabase {
    /** A pool connected to this test's database, to give to `startServer`. */
    db: SQL;
    /** Its URL, for a server in another process (DATABASE_URL). */
    url: string;
    /** Closes the pool and drops the database. */
    drop(): Promise<void>;
}

/**
 * A fresh database with every migration applied, for one test file: a copy of the
 * template prepareTestDatabases() migrated, which takes a few hundred milliseconds.
 *
 * Test files run in one process, so a database per file keeps their data apart. Call
 * `drop()` in `afterAll`; the preload in tests/setup.ts stops Postgres after the run.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
    cluster ??= prepare();
    const { local, admin } = await cluster;
    const name = `test_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
    await admin.unsafe(`create database ${name} template ${TEMPLATE}`);
    const url = local.url(name);
    const db = new SQL(url);
    return {
        db,
        url,
        async drop() {
            await db.close();
            await admin.unsafe(`drop database if exists ${name} with (force)`);
        },
    };
}

/** Stops what createTestDatabase started. Called once after the whole run (tests/setup.ts). */
export async function stopTestDatabases(): Promise<void> {
    if (!cluster) {
        return;
    }
    const { local, admin } = await cluster;
    cluster = undefined;
    await admin.close();
    await local.stop();
}
