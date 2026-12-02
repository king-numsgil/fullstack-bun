import { defineSemanticTokens } from "@pandacss/dev";

/** One color in both themes: dark is the base value, light applies under `_light`. */
function pair(dark: string, light: string) {
    return { value: { base: dark, _light: light } };
}

/**
 * The palette, as semantic tokens: every color has a dark and a light value, and code only
 * ever names the role (`fg`, `accent`), never a hex. There is no raw palette underneath on
 * purpose: with `strictTokens`, a color that is not listed here cannot be used.
 *
 * Dark is goblin-green ink on a near-black forest ground with parchment text; light is the
 * same on pale sage paper. `gold` is for warnings and highlights, `rose` and `sky` exist for
 * tags and charts.
 */
export const colors = defineSemanticTokens.colors({
    bg: pair("#111813", "#eceee0"),
    surface: pair("#162019", "#fbfaf1"),
    raised: pair("#1e2a21", "#e2e5d3"),
    line: pair("#2d3d30", "#cbd0b8"),
    fg: pair("#ebe3cc", "#1f2a1f"),
    muted: pair("#a59f88", "#5c6856"),
    accent: {
        DEFAULT: pair("#86cf6a", "#3d7d2a"),
        /** Text and icons on an `accent` background. */
        ink: pair("#0f1a0c", "#fbfaf1"),
        /** Tinted backgrounds: the current row, hover sweeps, selection. */
        soft: pair("rgba(134, 207, 106, 0.13)", "rgba(61, 125, 42, 0.12)"),
        /** Pressed and hovered primary buttons. */
        deep: pair("#3f7a2c", "#24521a"),
    },
    gold: {
        DEFAULT: pair("#e3b44f", "#876100"),
        soft: pair("rgba(227, 180, 79, 0.12)", "rgba(135, 97, 0, 0.1)"),
    },
    danger: {
        DEFAULT: pair("#e0675a", "#ad382c"),
        soft: pair("rgba(224, 103, 90, 0.1)", "rgba(173, 56, 44, 0.08)"),
    },
    rose: pair("#d48fb8", "#9c4276"),
    sky: pair("#8fc3d4", "#2c6c83"),
    /** The light sweep across a primary button on hover. */
    shine: pair("rgba(255, 255, 255, 0.25)", "rgba(255, 255, 255, 0.25)"),
    /** Dims the page behind a modal dialog. */
    scrim: pair("rgba(5, 9, 6, 0.72)", "rgba(31, 42, 31, 0.45)"),
    transparent: pair("transparent", "transparent"),
    current: pair("currentColor", "currentColor"),
});

/** Shadows are only used as markers: a bar on the left of a focused input or the current row. */
export const shadows = defineSemanticTokens.shadows({
    marker: { value: "inset 3px 0 0 {colors.accent}" },
    markerDanger: { value: "inset 3px 0 0 {colors.danger}" },
});
