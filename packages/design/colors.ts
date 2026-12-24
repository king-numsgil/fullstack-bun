import { defineSemanticTokens } from "@pandacss/dev";
import { palette, type PaletteColor } from "./palette.ts";

/** One color in both themes: dark is the base value, light applies under `_light`. */
function pair({ dark, light }: PaletteColor) {
    return { value: { base: dark, _light: light } };
}

/** The same in both themes. */
const same = (value: string) => pair({ dark: value, light: value });

/**
 * The palette (`palette.ts`), as semantic tokens: every color has a dark and a light value, and
 * code only ever names the role (`fg`, `accent`), never a hex. There is no raw palette
 * underneath on purpose: with `strictTokens`, a color that is not listed here cannot be used.
 */
export const colors = defineSemanticTokens.colors({
    bg: pair(palette.bg),
    surface: pair(palette.surface),
    raised: pair(palette.raised),
    line: pair(palette.line),
    fg: pair(palette.fg),
    muted: pair(palette.muted),
    accent: {
        DEFAULT: pair(palette.accent),
        ink: pair(palette["accent-ink"]),
        soft: pair(palette["accent-soft"]),
        deep: pair(palette["accent-deep"]),
    },
    gold: {
        DEFAULT: pair(palette.gold),
        soft: pair(palette["gold-soft"]),
    },
    danger: {
        DEFAULT: pair(palette.danger),
        soft: pair(palette["danger-soft"]),
    },
    rose: pair(palette.rose),
    sky: pair(palette.sky),
    /** The light sweep across a primary button on hover. */
    shine: same("rgba(255, 255, 255, 0.25)"),
    /** Dims the page behind a modal dialog. */
    scrim: pair({ dark: "rgba(5, 9, 6, 0.72)", light: "rgba(31, 42, 31, 0.45)" }),
    transparent: same("transparent"),
    current: same("currentColor"),
});

/** Shadows are only used as markers: a bar on the left of a focused input or the current row. */
export const shadows = defineSemanticTokens.shadows({
    marker: { value: "inset 3px 0 0 {colors.accent}" },
    markerDanger: { value: "inset 3px 0 0 {colors.danger}" },
});
