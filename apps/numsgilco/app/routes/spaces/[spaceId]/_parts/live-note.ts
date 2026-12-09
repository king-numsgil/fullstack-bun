// A note page with ```controls, made live: the server rendered it disabled, with the stored
// values and each computed part marked with its source (app/markdown/compute/redraw.ts). This
// enables the controls, fetches the notes its reader may see (`notes.context`, properties and
// vars, no bodies) and, as a control moves, records the value (overrides.ts) and computes every
// marked part again with the shared code, at most every THROTTLE_MS while dragging and once on
// release. Nothing is saved here: the page's bar does that.
import { mergeProperties } from "@/app/markdown/compute/controls.ts";
import { fromStored, propertyValue, type QueryNote } from "@/app/markdown/compute/note.ts";
import { computeBlock, selfNote } from "@/app/markdown/compute/outcomes.ts";
import { recomputedHtml } from "@/app/markdown/compute/redraw.ts";
import { formatNumber, kindOf as kindOfText, toText } from "@/app/markdown/compute/values.ts";
import { rpc } from "@/app/rpc.ts";
import { controlPanel } from "@/styled-system/recipes";
import { inputOf, kindOf, paint, paintError, rangeOf, shownFor, snap } from "./live-controls.ts";
import { currentOverrides, overrideEvents, removeOverride, setOverride } from "./overrides.ts";

/** How often a page recomputes while a control is dragged. */
export const THROTTLE_MS = 200;

/** How far a knob is dragged, up or down, to cross its whole range. */
const KNOB_TRAVEL_PX = 160;

const ERROR_CLASS = controlPanel().error;

/** Whether two values of a property are the same: as numbers when both are, else as written. */
function sameValue(a: string, b: string): boolean {
    if (kindOfText(a) === "number" && kindOfText(b) === "number") return Number(a) === Number(b);
    const off = (text: string) => (text.trim() === "" ? "false" : text.trim().toLowerCase());
    return off(a) === off(b);
}

/**
 * Makes the controls in `root` live, for note `noteId` of `spaceId`. Returns what stops it
 * (the page's HTML is about to change, or the page goes).
 */
export function startLiveNote(root: HTMLElement, spaceId: string, noteId: string): () => void {
    if (root.querySelector('[data-construct="controls"]') === null) return () => {};
    let notes: QueryNote[] | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = -Infinity;
    let ids = 0;
    let dragging: { knob: HTMLElement; control: HTMLElement; y: number; value: number } | null = null;

    for (const input of root.querySelectorAll<HTMLElement>("[data-property] :is(input, select, button)")) {
        input.removeAttribute("disabled");
    }
    for (const knob of root.querySelectorAll<HTMLElement>("[data-property] [role=slider]")) {
        knob.setAttribute("aria-disabled", "false");
    }

    const stored = () => notes?.find((note) => note.id === noteId) ?? null;

    /** Every marked part, computed again with the overrides as the note's properties. */
    function recompute(): void {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        last = performance.now();
        const note = stored();
        if (stopped || notes === null || note === null) return;
        const properties = mergeProperties(note.properties, currentOverrides(noteId));
        const context = { notes, self: selfNote(notes, { id: noteId, properties }) };
        const id = (prefix: string) => `${prefix}-live-${++ids}`;
        for (const part of root.querySelectorAll<HTMLElement>("[data-computed]")) {
            const kind = part.dataset.computed ?? "";
            const source = part.dataset.source ?? "";
            if (kind !== "controls") {
                const html = recomputedHtml(kind, source, context, id);
                if (html !== null) part.innerHTML = html;
                continue;
            }
            const outcome = computeBlock("controls", source, context);
            if (outcome?.kind !== "controls") continue;
            part.querySelectorAll<HTMLElement>("[data-property]").forEach((control, n) => {
                const row = outcome.outcome.controls[n];
                if (!row) return;
                const busy = dragging?.control === control || document.activeElement === inputOf(control);
                paint(control, row, busy);
                paintError(control, row.error, ERROR_CLASS);
            });
        }
        // How many times it recomputed: tests wait on it.
        root.dataset.recomputed = String(Number(root.dataset.recomputed ?? "0") + 1);
    }

    function schedule(): void {
        if (timer !== null) return;
        timer = setTimeout(recompute, Math.max(0, last + THROTTLE_MS - performance.now()));
    }

    /** A control was set to `value`: recorded (or forgotten, back at the stored value), shown, recomputed. */
    function set(control: HTMLElement, value: string, final: boolean): void {
        const property = control.dataset.property ?? "";
        const note = stored();
        const storedText = note === null ? null : toText(propertyValue(note, property));
        if (storedText !== null && sameValue(storedText, value)) removeOverride(noteId, property);
        else setOverride(noteId, property, value);
        paint(control, shownFor(control, value), true);
        if (final) recompute();
        else schedule();
    }

    const controlOf = (target: EventTarget | null) =>
        target instanceof Element ? target.closest<HTMLElement>("[data-property]") : null;

    function onInput(event: Event): void {
        const control = controlOf(event.target);
        const input = event.target;
        if (!control || !(input instanceof HTMLInputElement) || input.value === "") return;
        set(control, formatNumber(Number(input.value)), false);
    }

    function onChange(event: Event): void {
        const control = controlOf(event.target);
        const input = event.target;
        if (!control) return;
        if (input instanceof HTMLSelectElement) set(control, input.value, true);
        else if (input instanceof HTMLInputElement && input.value !== "") {
            set(control, formatNumber(Number(input.value)), true);
        }
    }

    function onClick(event: MouseEvent): void {
        const control = controlOf(event.target);
        const toggle = event.target instanceof Element ? event.target.closest("button[role=switch]") : null;
        if (!control || !toggle) return;
        set(control, String(toggle.getAttribute("aria-checked") !== "true"), true);
    }

    // Knobs: dragged up or down, or stepped with the keyboard.
    const knobOf = (target: EventTarget | null) =>
        target instanceof Element ? target.closest<HTMLElement>("[role=slider][data-value]") : null;

    function onPointerDown(event: PointerEvent): void {
        const knob = knobOf(event.target);
        const control = controlOf(knob);
        if (!knob || !control || knob.getAttribute("aria-disabled") === "true") return;
        event.preventDefault();
        knob.setPointerCapture(event.pointerId);
        knob.focus();
        dragging = { knob, control, y: event.clientY, value: Number(knob.dataset.value) };
    }

    function onPointerMove(event: PointerEvent): void {
        if (!dragging) return;
        const range = rangeOf(dragging.knob);
        const span = (range.max ?? 1) - (range.min ?? 0);
        const value = snap(dragging.value + ((dragging.y - event.clientY) / KNOB_TRAVEL_PX) * span, range);
        if (value !== Number(dragging.knob.dataset.value)) set(dragging.control, formatNumber(value), false);
    }

    function onPointerUp(): void {
        if (!dragging) return;
        const { control, knob } = dragging;
        dragging = null;
        set(control, formatNumber(Number(knob.dataset.value)), true);
    }

    function onKeyDown(event: KeyboardEvent): void {
        const knob = knobOf(event.target);
        const control = controlOf(knob);
        if (!knob || !control || kindOf(control) !== "knob") return;
        const range = rangeOf(knob);
        const value = Number(knob.dataset.value);
        const page = Math.max(range.step, ((range.max ?? 0) - (range.min ?? 0)) / 10);
        const next: Record<string, number> = {
            ArrowUp: value + range.step,
            ArrowRight: value + range.step,
            ArrowDown: value - range.step,
            ArrowLeft: value - range.step,
            PageUp: value + page,
            PageDown: value - page,
            Home: range.min ?? value,
            End: range.max ?? value,
        };
        if (!(event.key in next)) return;
        event.preventDefault();
        set(control, formatNumber(snap(next[event.key]!, range)), true);
    }

    /** Fetches the notes, then shows the page with the overrides it has. */
    async function load(): Promise<void> {
        try {
            const fetched = await rpc.api.notes.context({ spaceId });
            if (stopped) return;
            notes = fetched.map(fromStored);
            recompute();
        } catch (error) {
            console.error("This page's controls could not load the space's notes", error);
        }
    }

    function onCleared(event: Event): void {
        if (event instanceof CustomEvent && event.detail === noteId) void load();
    }

    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    root.addEventListener("click", onClick);
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("keydown", onKeyDown);
    overrideEvents.addEventListener("cleared", onCleared);
    void load();

    return () => {
        stopped = true;
        if (timer !== null) clearTimeout(timer);
        root.removeEventListener("input", onInput);
        root.removeEventListener("change", onChange);
        root.removeEventListener("click", onClick);
        root.removeEventListener("pointerdown", onPointerDown);
        root.removeEventListener("pointermove", onPointerMove);
        root.removeEventListener("pointerup", onPointerUp);
        root.removeEventListener("pointercancel", onPointerUp);
        root.removeEventListener("keydown", onKeyDown);
        overrideEvents.removeEventListener("cleared", onCleared);
    };
}
