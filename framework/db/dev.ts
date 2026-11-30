// The dev server's database, ready before the server starts.
import { SQL } from "bun";
import { ensureDatabase, startLocalPostgres, type LocalPostgres } from "./local.ts";
import { migrate } from "./migrate.ts";

export interface DevDatabase {
    db: SQL;
    url: string;
    local: LocalPostgres;
}

/**
 * Starts the local Postgres (or reuses one already running), creates the app's
 * database on the first run, and applies pending migrations. The dev server awaits
 * it before serving, so a request never meets a missing table.
 *
 * Postgres runs outside the dev server's process, so Ctrl+C (SIGINT) and SIGTERM stop
 * it before exiting, if this process started it. Call this once per process: `bun --hot`
 * re-runs server.ts, which keeps the first result on globalThis.
 */
export async function startDevDatabase(name = "app"): Promise<DevDatabase> {
    const local = await startLocalPostgres();
    const shutDown = () => {
        void local.stop().finally(() => process.exit(0));
    };
    process.once("SIGINT", shutDown);
    process.once("SIGTERM", shutDown);
    const admin = new SQL(local.url("postgres"), { max: 1 });
    try {
        await ensureDatabase(admin, name);
    } finally {
        await admin.close();
    }
    const url = local.url(name);
    const db = new SQL(url);
    for (const migration of await migrate(db)) {
        console.log(`db: applied ${migration}`);
    }
    return { db, url, local };
}
