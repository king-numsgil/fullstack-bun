#!/usr/bin/env bun
// Imports the Pathfinder rules from data/codex.json (the Archive of Nethys scrape) into the
// rules tables: `bun run import-rules [--dry-run] [codex.json]`. On DATABASE_URL when set,
// the dev database otherwise. Re-runnable: rows are updated in place by their codex key, so
// links to rules survive it. --dry-run builds and checks every row and touches no database.
import { SQL } from "bun";
import type { Codex } from "@/server/rules/codex.ts";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const file = args.find((arg) => !arg.startsWith("--")) ?? `${import.meta.dir}/../data/codex.json`;

console.log(`Reading ${file}...`);
const codex = (await Bun.file(file).json()) as Codex;
console.log(
    `  Generated ${codex.generatedAt}: ${codex.spells.length} spells, ${codex.feats.length} feats, ` +
        `${codex.deities.length} deities, ${codex.domains.length} domains, ${codex.subdomains.length} subdomains, ` +
        `${codex.bloodlines.length}+${codex.bloodragerBloodlines.length} bloodlines, ` +
        `${codex.patrons.length} patrons, ${codex.mysteries.length} mysteries, ` +
        `${codex.psychicDisciplines.length} psychic disciplines`,
);

const { rows, warnings } = buildRows(codex);

if (warnings.length) {
    console.log(`\n${warnings.length} warning(s), each entry left out:`);
    for (const warning of warnings) {
        console.log(`  ${warning}`);
    }
}

if (dryRun) {
    console.log("\nRows:");
    for (const [table, list] of Object.entries(rows)) {
        console.log(`  ${table.padEnd(20)} ${list.length}`);
    }
    console.log("\nDry run: no database touched.");
    process.exit(0);
}

let db: SQL;
let stop = async (): Promise<void> => undefined;
if (process.env.DATABASE_URL) {
    db = new SQL(process.env.DATABASE_URL);
} else {
    const { startDevDatabase } = await import("@numsgil/framework/db");
    const dev = await startDevDatabase();
    db = dev.db;
    stop = () => dev.local.stop();
}

const started = performance.now();
const reports = await importRules(db, rows);
console.log(`\nImported in ${Math.round(performance.now() - started)} ms:`);
console.log(`  ${"table".padEnd(20)} ${"added".padStart(7)} ${"changed".padStart(7)} ${"removed".padStart(7)}`);
for (const { table, added, changed, removed } of reports) {
    console.log(
        `  ${table.padEnd(20)} ${String(added).padStart(7)} ${String(changed).padStart(7)} ${String(removed).padStart(7)}`,
    );
}
await db.close();
await stop();
