// One control of a ```controls block in the page (its HTML: app/markdown/compute/controls.ts):
// reading what it is set to, and painting a value into it without replacing it, so the one
// being dragged keeps its pointer and focus.
import {
    controlText,
    fractionOf,
    knobGeometry,
    type ControlKind,
    type ControlRow,
} from "@/app/markdown/compute/controls.ts";
import { formatNumber } from "@/app/markdown/compute/values.ts";

/** What a control shows, as far as the page can tell without computing. */
type Shown = Pick<ControlRow, "kind" | "number" | "on" | "text" | "unit" | "min" | "max" | "step">;

/** The input of a control: a range, number, select, switch or knob element. */
export const inputOf = (control: HTMLElement) =>
    control.querySelector<HTMLElement>("input, select, button[role=switch], [role=slider]");

export const kindOf = (control: HTMLElement) => (control.dataset.kind ?? "slider") as ControlKind;

const numberAttribute = (element: Element, name: string): number | null => {
    const raw = element.getAttribute(name);
    return raw === null || raw === "" || raw === "null" ? null : Number(raw);
};

/** A knob's or range's min, max and step. */
export function rangeOf(input: Element): { min: number | null; max: number | null; step: number } {
    const knob = input.getAttribute("role") === "slider";
    return {
        min: numberAttribute(input, knob ? "data-min" : "min"),
        max: numberAttribute(input, knob ? "data-max" : "max"),
        step: numberAttribute(input, knob ? "data-step" : "step") ?? 1,
    };
}

/** `value` on the control's steps, within its range, without float noise. */
export function snap(value: number, range: ReturnType<typeof rangeOf>): number {
    const base = range.min ?? 0;
    let snapped = base + Math.round((value - base) / range.step) * range.step;
    if (range.min !== null) snapped = Math.max(range.min, snapped);
    if (range.max !== null) snapped = Math.min(range.max, snapped);
    return Number(snapped.toPrecision(12));
}

/** What a property is set to by the control's value: the text a save writes. */
export function shownFor(control: HTMLElement, value: string): Shown {
    const input = inputOf(control);
    const range = input ? rangeOf(input) : { min: null, max: null, step: 1 };
    return {
        kind: kindOf(control),
        number: Number(value) || 0,
        on: value === "true",
        text: value,
        unit: control.dataset.unit ?? null,
        ...range,
    };
}

/** Writes `shown` into the control: its output, its input's value (unless `keepValue`), its range. */
export function paint(control: HTMLElement, shown: Shown, keepValue: boolean): void {
    const input = inputOf(control);
    const output = control.querySelector("output");
    const text = controlText(shown);
    if (output) output.textContent = text;
    if (!input) return;
    const fraction = fractionOf(shown.number, shown.min, shown.max);
    switch (shown.kind) {
        case "slider":
        case "number": {
            const field = input as HTMLInputElement;
            for (const [name, value] of [
                ["min", shown.min],
                ["max", shown.max],
                ["step", shown.step],
            ] as const) {
                if (value === null) field.removeAttribute(name);
                else field.setAttribute(name, String(value));
            }
            if (!keepValue) field.value = formatNumber(shown.number);
            if (shown.kind === "slider") {
                field.style.setProperty("--slider-fill", `${Math.round(fraction * 1000) / 10}%`);
                field.setAttribute("aria-valuetext", text);
            }
            break;
        }
        case "knob": {
            const dial = knobGeometry(fraction);
            input.querySelector("path:nth-of-type(2)")?.setAttribute("d", dial.fill);
            input.querySelector("line")?.setAttribute("x2", dial.x);
            input.querySelector("line")?.setAttribute("y2", dial.y);
            input.dataset.value = String(shown.number);
            input.dataset.min = String(shown.min);
            input.dataset.max = String(shown.max);
            input.dataset.step = String(shown.step);
            input.setAttribute("aria-valuenow", String(shown.number));
            input.setAttribute("aria-valuemin", String(shown.min));
            input.setAttribute("aria-valuemax", String(shown.max));
            input.setAttribute("aria-valuetext", text);
            break;
        }
        case "toggle":
            input.setAttribute("aria-checked", String(shown.on));
            break;
        case "select": {
            const select = input as HTMLSelectElement;
            if (!keepValue && select.value !== shown.text) {
                const known = [...select.options].some((option) => option.value === shown.text);
                if (!known) select.add(new Option(shown.text || "—", shown.text), 0);
                select.value = shown.text;
            }
            break;
        }
    }
}

/** Shows or clears a control's error (its range stopped being a number, say). */
export function paintError(control: HTMLElement, error: string | null, className: string): void {
    let note = control.querySelector<HTMLElement>(`.${CSS.escape(className)}`);
    if (error === null) {
        note?.remove();
        return;
    }
    if (!note) {
        note = document.createElement("span");
        note.className = className;
        control.append(note);
    }
    note.textContent = error;
}
