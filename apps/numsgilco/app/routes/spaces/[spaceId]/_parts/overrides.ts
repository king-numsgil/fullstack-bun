// The values a reader set with a note's controls, not saved: per note, in memory, for the
// tab's life (leaving the note and coming back keeps them; a reload forgets them).
import { createSignal } from "solid-js";

const store = new Map<string, Map<string, string>>();
// Bumped on every change, so pages reading the store follow it.
const [revision, setRevision] = createSignal(0);

const bump = () => setRevision((n) => n + 1);

/** A note's overrides, by property name as its control writes it. Tracked. */
export function overridesOf(noteId: string): ReadonlyMap<string, string> {
    revision();
    return new Map(store.get(noteId) ?? []);
}

/** The same, untracked and as it is right now: for event handlers and the page's controller. */
export const currentOverrides = (noteId: string): ReadonlyMap<string, string> => store.get(noteId) ?? new Map();

export function setOverride(noteId: string, property: string, value: string): void {
    const values = store.get(noteId) ?? new Map<string, string>();
    values.set(property, value);
    store.set(noteId, values);
    bump();
}

/** Forgets one override: the control is back at the stored value. */
export function removeOverride(noteId: string, property: string): void {
    const values = store.get(noteId);
    if (!values?.delete(property)) return;
    if (values.size === 0) store.delete(noteId);
    bump();
}

/** Dispatches "cleared" (detail: the note's id) when a note's overrides are forgotten: its page redraws. */
export const overrideEvents = new EventTarget();

/** Forgets a note's overrides: reset, or saved. */
export function clearOverrides(noteId: string): void {
    if (!store.delete(noteId)) return;
    bump();
    overrideEvents.dispatchEvent(new CustomEvent("cleared", { detail: noteId }));
}
