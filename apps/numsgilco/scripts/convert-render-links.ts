#!/usr/bin/env bun
// Rewrites the vault's links to md-mcp's render files into links to the imported renders, in
// place, for copying the notes over by hand (the vault is a git repository: reset it after):
//
//     bun run convert-render-links <vault> [--dry-run]
//
// Every .md file under <vault> is read, except under folders named renders or renders-oui (the
// render notes themselves) and hidden ones (.git, .obsidian). The map from file to render comes
// from DATABASE_URL when set (production through the SSH tunnel: set it in the shell, never in
// .env), the dev database otherwise. Files the map lacks are left as written and listed.
// --dry-run writes nothing. The logic is server/renders/old-links.ts.
import { join } from "node:path";
import { SQL } from "bun";
import { convertRenderLinks } from "@/server/renders/old-links.ts";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const vault = args.find((arg) => !arg.startsWith("--"));
if (!vault) {
    console.error('Give the vault\'s folder, e.g. bun run convert-render-links "F:/.../vault" --dry-run');
    process.exit(1);
}

const SKIPPED = new Set(["renders", "renders-oui"]);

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
    const rows = await db<{ file: string; id: string }[]>`
        select g.tams_job_id || '-' || (i.position + 1) || '.png' as file, i.id
        from generation_images i join generations g on g.id = i.generation_id
        where g.tams_job_id is not null`;
    const files = new Map(rows.map((row) => [row.file, row.id]));
    console.log(`${files.size} render files known.${dryRun ? " Dry run: nothing written." : ""}\n`);

    let notes = 0;
    let links = 0;
    let missing = 0;
    for await (const path of new Bun.Glob("**/*.md").scan({ cwd: vault })) {
        if (path.split(/[\\/]/).some((part) => SKIPPED.has(part))) continue;
        const full = join(vault, path);
        const text = await Bun.file(full).text();
        const result = convertRenderLinks(text, files);
        if (result.converted === 0 && result.missing.length === 0) continue;
        if (result.converted > 0) {
            notes++;
            links += result.converted;
            if (!dryRun) await Bun.write(full, result.text);
        }
        console.log(`${path}: ${result.converted} converted`);
        for (const miss of result.missing) {
            missing++;
            console.log(`    line ${miss.line}: ${miss.file} has no render, left as written`);
        }
    }
    console.log(
        `\n${dryRun ? "Would convert" : "Converted"} ${links} link(s) in ${notes} note(s); ${missing} left as written.`,
    );
} finally {
    await db.close();
    await stop();
}
