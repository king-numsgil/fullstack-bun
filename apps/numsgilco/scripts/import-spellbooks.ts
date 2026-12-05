#!/usr/bin/env bun
// Imports the old app's spellbooks (the Cloudflare Worker's database) once, at go-live, after
// `bun run import-rules`:
//
//     bun run import-spellbooks [--dry-run] [--replace] [--discord <id>]
//
// The Worker's database is WORKER_DATABASE_URL, else the Hyperdrive local connection string
// (CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE, as wrangler names it). This one is
// DATABASE_URL when set, the dev database otherwise. --discord takes one user only; --dry-run
// reads both and writes nothing; --replace writes over characters an earlier run brought in.
// The logic is server/rules/worker-import.ts.
import { SQL } from "bun";
import { importWorker, readWorker } from "@/server/rules/worker-import.ts";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const replace = args.includes("--replace");
const at = args.indexOf("--discord");
const discordId = at >= 0 ? args[at + 1] : undefined;
if (at >= 0 && !discordId) {
    console.error("--discord needs a Discord user id.");
    process.exit(1);
}

const oldUrl = process.env.WORKER_DATABASE_URL ?? process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;
if (!oldUrl) {
    console.error("Set WORKER_DATABASE_URL to the Worker's database.");
    process.exit(1);
}

const old = new SQL(oldUrl);
console.log(`Reading the Worker's spellbooks${discordId ? " (one Discord account)" : ""}...`);
const data = await readWorker(old, discordId);
await old.close();
console.log(
    `  ${data.users.length} users with Discord, ${data.characters.length} characters, ${data.spells.length} known spells, ` +
        `${data.prepared.length} prepared slots, ${data.sources.length} sources`,
);

let db: SQL;
let stop = async (): Promise<void> => undefined;
if (process.env.DATABASE_URL) {
    console.log("Writing to DATABASE_URL.");
    db = new SQL(process.env.DATABASE_URL);
} else {
    console.log("Writing to the dev database.");
    const { startDevDatabase } = await import("@numsgil/framework/db");
    const dev = await startDevDatabase();
    db = dev.db;
    stop = () => dev.local.stop();
}

try {
    const report = await importWorker(db, data, { dryRun, replace });
    if (report.warnings.length > 0) {
        console.log(`\n${report.warnings.length} warning(s):`);
        for (const warning of report.warnings) console.log(`  ${warning}`);
    }
    console.log(dryRun ? "\nWould import (dry run, nothing written):" : "\nImported:");
    console.log(`  users        ${report.usersMatched} matched, ${report.usersCreated} created`);
    console.log(
        `  characters   ${report.charactersAdded} added, ${report.charactersReplaced} replaced, ` +
            `${report.charactersKept} already here (kept${replace ? "" : "; --replace writes over them"})`,
    );
    console.log(`  with ${report.spells} known spells, ${report.prepared} prepared slots, ${report.sources} sources`);
} finally {
    await db.close();
    await stop();
}
