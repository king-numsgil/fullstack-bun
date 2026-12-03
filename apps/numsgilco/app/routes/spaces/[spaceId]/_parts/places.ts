/** A note the edited note can go inside, with its depth in the tree (for indenting it in a select). */
export interface Place {
    id: string;
    title: string;
    depth: number;
}

/** The notes a note can go inside, in tree order: all but `skip` and those below it (a note cannot move under itself). */
export function placesFor(
    notes: { id: string; parentId: string | null; title: string }[],
    skip: string | undefined,
): Place[] {
    const ids = new Set(notes.map((note) => note.id));
    const byParent = new Map<string | null, typeof notes>();
    for (const note of notes) {
        const parent = note.parentId !== null && ids.has(note.parentId) ? note.parentId : null;
        const siblings = byParent.get(parent);
        if (siblings) siblings.push(note);
        else byParent.set(parent, [note]);
    }
    const places: Place[] = [];
    const visit = (parent: string | null, depth: number) => {
        for (const note of byParent.get(parent) ?? []) {
            if (note.id === skip) continue;
            places.push({ id: note.id, title: note.title, depth });
            visit(note.id, depth + 1);
        }
    };
    visit(null, 0);
    return places;
}
