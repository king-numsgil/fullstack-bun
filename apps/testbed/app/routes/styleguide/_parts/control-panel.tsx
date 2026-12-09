import { createSignal } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { controlPanel, knob, panel, slider, toggleSwitch } from "@/styled-system/recipes";

/** A knob's arcs in its 48 × 48 box, 270° open at the bottom: the whole track, and filled to half. */
const TRACK = "M11.27 36.73A18 18 0 1 1 36.73 36.73";
const HALF = "M11.27 36.73A18 18 0 0 1 24.00 6.00";

/** What a note's ```controls block draws: a panel of a slider, a knob, a switch, a select and a number. */
export function ControlPanel() {
    const p = controlPanel();
    const k = controlPanel({ layout: "knob" });
    const dial = knob();
    const [speed, setSpeed] = createSignal(40);
    const [lit, setLit] = createSignal(true);
    return (
        <section id="sg-controls" class={panel()}>
            <h3>Controls</h3>
            <div class={p.root}>
                <div class={p.control}>
                    <label class={p.header} for="sg-speed">
                        <span class={p.label}>Speed</span>
                        <output class={p.output} for="sg-speed">
                            {speed()} km/h
                        </output>
                    </label>
                    <input
                        type="range"
                        id="sg-speed"
                        class={slider()}
                        min="0"
                        max="100"
                        value={speed()}
                        style={{ "--slider-fill": `${speed()}%` }}
                        onInput={(event) => setSpeed(Number(event.currentTarget.value))}
                    />
                </div>
                <div class={k.control}>
                    <div class={k.header}>
                        <span class={k.label} id="sg-angle-label">
                            Angle
                        </span>
                        <output class={k.output}>45°</output>
                    </div>
                    <div
                        class={dial.root}
                        role="slider"
                        tabindex="0"
                        aria-labelledby="sg-angle-label"
                        aria-valuemin={0}
                        aria-valuemax={90}
                        aria-valuenow={45}
                    >
                        <svg class={dial.dial} viewBox="0 0 48 48" aria-hidden="true">
                            <path class={dial.track} d={TRACK} />
                            <path class={dial.fill} d={HALF} />
                            <line class={dial.indicator} x1="24" y1="24" x2="24" y2="14.1" />
                        </svg>
                    </div>
                </div>
                <div class={p.control}>
                    <div class={p.header}>
                        <label class={p.label} for="sg-lit">
                            Lantern
                        </label>
                        <output class={p.output}>{lit() ? "On" : "Off"}</output>
                        <button
                            type="button"
                            id="sg-lit"
                            class={toggleSwitch()}
                            role="switch"
                            aria-checked={lit() ? "true" : "false"}
                            onClick={() => setLit(!lit())}
                        />
                    </div>
                </div>
                <div class={p.control}>
                    <label class={p.header} for="sg-pace">
                        <span class={p.label}>Pace</span>
                        <output class={p.output}>steady</output>
                    </label>
                    <select id="sg-pace" {...noAutofill}>
                        <option>slow</option>
                        <option selected>steady</option>
                        <option>forced</option>
                    </select>
                </div>
                <div class={p.control}>
                    <label class={p.header} for="sg-level">
                        <span class={p.label}>Minimum level</span>
                        <output class={p.output}>4</output>
                    </label>
                    <input type="number" id="sg-level" min="1" max="10" value="4" {...noAutofill} />
                </div>
                <div class={p.control}>
                    <label class={p.header} for="sg-broken">
                        <span class={p.label}>Range</span>
                        <output class={p.output}>0</output>
                    </label>
                    <input type="range" id="sg-broken" class={slider()} disabled />
                    <span class={p.error}>max is not a number</span>
                </div>
            </div>
        </section>
    );
}
