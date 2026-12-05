// Writes the rules tables from built rows, in one transaction. Entries (spells, feats, domains...)
// are upserted by id, so a re-import keeps every id and only rewrites the rows that changed;
// entries gone from the codex are deleted. The links between entries are derived data: they are
// deleted and written again whole.
import type { SQL } from "bun";
import { ENTRY_TABLES, type RuleRows, type RuleTable } from "./rows.ts";

export interface TableReport {
    table: RuleTable;
    /** Rows written: the links, or the new entries. */
    added: number;
    /** Entries whose content changed. */
    changed: number;
    /** Entries no longer in the codex. */
    removed: number;
}

// Rows per statement: Postgres takes at most 65535 parameters, and spells have 30 columns.
const BATCH = 500;

const ENTRIES = new Set<RuleTable>(ENTRY_TABLES);

/** Imports `rows` (from `buildRows`) into the rules tables. Returns what changed, per table. */
export async function importRules(db: SQL, rows: RuleRows): Promise<TableReport[]> {
    const tables = Object.keys(rows) as RuleTable[];
    const links = tables.filter((table) => !ENTRIES.has(table));

    return db.begin(async (tx) => {
        const reports = new Map<RuleTable, TableReport>(
            tables.map((table) => [table, { table, added: 0, changed: 0, removed: 0 }]),
        );
        const report = (table: RuleTable): TableReport => {
            const found = reports.get(table);
            if (!found) throw new Error(`Unknown rules table ${table}`);
            return found;
        };

        // Links first, so no entry is held by a link while it changes or goes.
        for (const table of links.toReversed()) {
            await tx`delete from ${tx(table)}`;
        }

        for (const table of tables) {
            const list: object[] = rows[table];
            for (let at = 0; at < list.length; at += BATCH) {
                const batch = list.slice(at, at + BATCH);
                if (!ENTRIES.has(table)) {
                    await tx`insert into ${tx(table)} ${tx(batch)}`;
                    report(table).added += batch.length;
                    continue;
                }
                // Column names come from this file's row types, never from the codex.
                const columns = Object.keys(batch[0] ?? {}).filter((column) => column !== "id");
                const set = columns.map((column) => `"${column}" = excluded."${column}"`).join(", ");
                // Unchanged rows are left alone (and not returned); xmax = 0 marks a new row.
                const written = await tx<{ added: boolean }[]>`
                    insert into ${tx(table)} as current ${tx(batch)}
                    on conflict (id) do update set ${tx.unsafe(set)}
                    where (current.*) is distinct from (excluded.*)
                    returning (xmax = 0) as added`;
                const added = written.filter((row) => row.added).length;
                report(table).added += added;
                report(table).changed += written.length - added;
            }
        }

        // Entries gone from the codex, those that others refer to last.
        for (const table of ENTRY_TABLES.toReversed()) {
            const ids = rows[table].map((row) => row.id);
            const removed = await tx`delete from ${tx(table)} where id <> all(${tx.array(ids, "TEXT")})`;
            report(table).removed = removed.count;
        }

        return [...reports.values()];
    });
}
