#!/usr/bin/env bun
// Imports md-mcp's old renders once, from the vault, into one user's Gallery:
//
//     bun run import-renders <folder>... [--dry-run] [--user <username>] [--client <host>] [--concurrency <n>]
//
// Each folder holds render notes and their PNGs (image-gen/renders/, renders-oui/). The
// database is DATABASE_URL when set (production through the SSH tunnel: set it in the shell,
// never in .env, which the dev server reads), the dev database otherwise. The files go to the
// bucket of .env either way. The user is --user, else the admin (DISCORD_USER_ID's account).
// --client sets the calls' client host (the Gallery's filter); none by default. --dry-run reads,
// converts and counts, and writes nothing. A rerun skips calls already there (by TAMS job).
// The logic is server/renders/old-import.ts.
import { SQL } from "bun";
import { importOldRenders, readOldRenders } from "@/server/renders/old-import.ts";
import { s3Storage } from "@/server/storage.ts";

const args = process.argv.slice(2);
const folders: string[] = [];
const flags = new Map<string, string>();
let dryRun = false;
for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--dry-run") dryRun = true;
    else if (arg.startsWith("--")) {
        const value = args[++i];
        if (value === undefined) {
            console.error(`${arg} needs a value.`);
            process.exit(1);
        }
        flags.set(arg, value);
    } else folders.push(arg);
}
if (folders.length === 0) {
    console.error('Give the folders to import, e.g. bun run import-renders "F:/.../image-gen/renders"');
    process.exit(1);
}
if (!process.env.S3_BUCKET) {
    console.error("S3_BUCKET is not set: the bucket's settings are in the app's .env.");
    process.exit(1);
}

console.log(`Reading ${folders.join(", ")}...`);
const { renders, problems } = await readOldRenders(folders);
const images = renders.reduce((sum, render) => sum + render.images.length, 0);
console.log(`  ${renders.length} calls, ${images} images`);
if (problems.length > 0) {
    console.log(`  ${problems.length} note(s) left out:`);
    for (const problem of problems) console.log(`    ${problem}`);
}

let db: SQL;
let stop = async (): Promise<void> => undefined;
if (process.env.DATABASE_URL) {
    console.log(`Database: DATABASE_URL (${new URL(process.env.DATABASE_URL).host}).`);
    db = new SQL(process.env.DATABASE_URL);
} else {
    console.log("Database: the dev database.");
    const { startDevDatabase } = await import("@numsgil/framework/db");
    const dev = await startDevDatabase();
    db = dev.db;
    stop = () => dev.local.stop();
}

try {
    const username = flags.get("--user");
    const discordId = process.env.DISCORD_USER_ID;
    const [user] = username
        ? await db<{ id: number; username: string }[]>`select id, username from users where username = ${username}`
        : await db<{ id: number; username: string }[]>`
            select u.id, u.username from users u join discord_accounts d on d.user_id = u.id
            where d.discord_id = ${discordId ?? ""}`;
    if (!user) {
        throw new Error(username ? `No user ${username}` : "No account for DISCORD_USER_ID: pass --user");
    }
    const clientHost = flags.get("--client") ?? null;
    console.log(
        `As ${user.username} (#${user.id}), client ${clientHost ?? "none"}, to ${process.env.S3_PUBLIC_URL ?? process.env.S3_BUCKET}` +
            (dryRun ? " (dry run: nothing written)" : ""),
    );
    const report = await importOldRenders(db, s3Storage(), renders, {
        userId: user.id,
        clientHost,
        dryRun,
        concurrency: Number(flags.get("--concurrency") ?? 4),
        log: (line) => console.log(line),
    });
    console.log(dryRun ? "\nWould import (dry run):" : "\nImported:");
    console.log(`  ${report.imported} calls, ${report.images} images; ${report.skipped} already there`);
    if (report.failed.length > 0) {
        console.log(`  ${report.failed.length} failed (run again to retry them):`);
        for (const failure of report.failed) console.log(`    ${failure}`);
        process.exitCode = 1;
    }
} finally {
    await db.close();
    await stop();
}
