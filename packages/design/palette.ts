/** One color in both themes. */
export interface PaletteColor {
    dark: string;
    light: string;
}

const color = (dark: string, light: string): PaletteColor => ({ dark, light });

/**
 * The palette's values, by role. `colors.ts` makes the design system's tokens of them; it is a
 * file of its own, with no import, for what cannot use the page's CSS variables and needs the
 * values themselves (an SVG shown as an image, drawn on a server).
 *
 * Dark is goblin-green ink on a near-black forest ground with parchment text; light is the
 * same on pale sage paper. `gold` is for warnings and highlights, `rose` and `sky` exist for
 * tags and charts.
 */
export const palette = {
    bg: color("#111813", "#eceee0"),
    surface: color("#162019", "#fbfaf1"),
    raised: color("#1e2a21", "#e2e5d3"),
    line: color("#2d3d30", "#cbd0b8"),
    fg: color("#ebe3cc", "#1f2a1f"),
    muted: color("#a59f88", "#5c6856"),
    accent: color("#86cf6a", "#3d7d2a"),
    /** Text and icons on an `accent` background. */
    "accent-ink": color("#0f1a0c", "#fbfaf1"),
    /** Tinted backgrounds: the current row, hover sweeps, selection. */
    "accent-soft": color("rgba(134, 207, 106, 0.13)", "rgba(61, 125, 42, 0.12)"),
    /** Pressed and hovered primary buttons. */
    "accent-deep": color("#3f7a2c", "#24521a"),
    gold: color("#e3b44f", "#876100"),
    "gold-soft": color("rgba(227, 180, 79, 0.12)", "rgba(135, 97, 0, 0.1)"),
    danger: color("#e0675a", "#ad382c"),
    "danger-soft": color("rgba(224, 103, 90, 0.1)", "rgba(173, 56, 44, 0.08)"),
    rose: color("#d48fb8", "#9c4276"),
    sky: color("#8fc3d4", "#2c6c83"),
};
