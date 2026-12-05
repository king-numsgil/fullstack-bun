// Bloodline, patron, mystery and discipline lists store the CLASS level that grants a spell,
// not the spell's level (db/migrations/0008_pathfinder_rules.sql). These convert:
// - sorcerer bloodlines grant at 3, 5, ..., 19 (spell levels 1 to 9);
// - bloodrager bloodlines at 7, 10, 13, 16 (spell levels 1 to 4);
// - witch patrons and oracle mysteries at 2, 4, ..., 18 (spell levels 1 to 9);
// - psychic disciplines at 1, 4, 6, ..., 18 (spell levels 1 to 9).
// The SQL forms in spells.ts compute the same, with integer division.

export function bloodlineLevel(bloodrager: boolean, classLevel: number): number {
    return bloodrager ? Math.trunc((classLevel - 4) / 3) : Math.trunc((classLevel - 1) / 2);
}

/** Patrons and mysteries. */
export function evenClassLevel(classLevel: number): number {
    return Math.trunc(classLevel / 2);
}

export function disciplineLevel(classLevel: number): number {
    return Math.max(1, Math.trunc(classLevel / 2));
}
