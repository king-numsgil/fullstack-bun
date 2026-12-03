// Writing a note's history (note_versions): after each change, the note as it now is, at
// its `version`. Callers bump `notes.version` in the same statement that changes the note,
// then record, in the same transaction.
import type { SQL } from "bun";
import type { Ulid } from "./ulid.ts";

/** Why a version exists: shown in the history. */
export type VersionReason = "create" | "save" | "rename" | "restore" | "untrash";

/** Copies the note's current state into its history, at its current version. */
export async function recordVersion(
    tx: SQL,
    noteId: Ulid,
    reason: VersionReason,
    savedBy: number | null,
): Promise<void> {
    await tx`
        insert into note_versions
            (note_id, version, space_id, title, body, tags, properties, parent_id, visibility, portrait_id, reason, saved_by)
        select id, version, space_id, title, body, tags, properties, parent_id, visibility, portrait_id, ${reason}, ${savedBy}
        from notes where id = ${noteId}`;
}
