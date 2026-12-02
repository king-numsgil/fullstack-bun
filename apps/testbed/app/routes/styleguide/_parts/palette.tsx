import { For } from "solid-js";
import { css } from "@/styled-system/css";
import { panel } from "@/styled-system/recipes";

const swatches = [
    { name: "bg", note: "page ground", class: css({ background: "bg" }) },
    { name: "surface", note: "panels", class: css({ background: "surface" }) },
    { name: "raised", note: "hover, wells", class: css({ background: "raised" }) },
    { name: "line", note: "borders", class: css({ background: "line" }) },
    { name: "fg", note: "text", class: css({ background: "fg" }) },
    { name: "muted", note: "secondary text", class: css({ background: "muted" }) },
    { name: "accent", note: "actions, current", class: css({ background: "accent" }) },
    { name: "accent.soft", note: "tints", class: css({ background: "accent.soft" }) },
    { name: "accent.deep", note: "pressed", class: css({ background: "accent.deep" }) },
    { name: "gold", note: "warnings, highlights", class: css({ background: "gold" }) },
    { name: "danger", note: "errors, damage", class: css({ background: "danger" }) },
    { name: "rose", note: "tags", class: css({ background: "rose" }) },
    { name: "sky", note: "tags", class: css({ background: "sky" }) },
];

const styles = {
    grid: css({ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(9rem, 1fr))", gap: "3" }),
    swatch: css({ display: "flex", alignItems: "center", gap: "2" }),
    chip: css({
        flexShrink: "0",
        width: "8",
        height: "8",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
    }),
    name: css({ display: "grid", "& code": { fontSize: "sm" }, "& small": { fontSize: "xs", color: "muted" } }),
    type: css({ display: "grid", gap: "4", "& *": { margin: "0" } }),
    sample: css({ display: "grid", gap: "1" }),
    caption: css({ textStyle: "mono", fontSize: "xs", color: "muted" }),
    title: css({ textStyle: "title", fontSize: "3xl" }),
    heading: css({ textStyle: "heading" }),
    label: css({ textStyle: "label" }),
    prose: css({ textStyle: "prose", maxWidth: "prose" }),
    mono: css({ textStyle: "mono", fontSize: "lg" }),
};

/** Every color token, with what it is for. Flip the theme to see both values. */
export function Palette() {
    return (
        <section class={panel()}>
            <h3>Colors</h3>
            <div class={styles.grid}>
                <For each={swatches}>
                    {(swatch) => (
                        <div class={styles.swatch}>
                            <span class={`${styles.chip} ${swatch.class}`} />
                            <span class={styles.name}>
                                <code>{swatch.name}</code>
                                <small>{swatch.note}</small>
                            </span>
                        </div>
                    )}
                </For>
            </div>
        </section>
    );
}

/** The five text styles, each with its name. */
export function Type() {
    return (
        <section class={panel()}>
            <h3>Type</h3>
            <div class={styles.type}>
                <div class={styles.sample}>
                    <span class={styles.caption}>title · Fraunces</span>
                    <p class={styles.title}>The Salt Marches</p>
                </div>
                <div class={styles.sample}>
                    <span class={styles.caption}>heading · Recursive</span>
                    <p class={styles.heading}>Initiative</p>
                </div>
                <div class={styles.sample}>
                    <span class={styles.caption}>label · Recursive</span>
                    <p class={styles.label}>Session date</p>
                </div>
                <div class={styles.sample}>
                    <span class={styles.caption}>prose · Recursive</span>
                    <p class={styles.prose}>
                        Nobody farms the Salt Marches twice. The first harvest comes up white and bitter, and by the
                        second spring the ground has eaten the fence posts down to the waterline.
                    </p>
                </div>
                <div class={styles.sample}>
                    <span class={styles.caption}>mono · Recursive MONO</span>
                    <p class={styles.mono}>+6 · 1d10+1 · CR 1/3 · 0123456789</p>
                </div>
            </div>
        </section>
    );
}
