import { defineTokens } from "@pandacss/dev";

/** A 4px grid (0.25rem per step), named like Panda's own so `padding: "4"` means 1rem. */
const spacing = defineTokens.spacing({
    0: { value: "0rem" },
    px: { value: "1px" },
    0.5: { value: "0.125rem" },
    0.75: { value: "0.1875rem" },
    1: { value: "0.25rem" },
    1.5: { value: "0.375rem" },
    2: { value: "0.5rem" },
    2.5: { value: "0.625rem" },
    3: { value: "0.75rem" },
    3.5: { value: "0.875rem" },
    4: { value: "1rem" },
    5: { value: "1.25rem" },
    5.5: { value: "1.375rem" },
    6: { value: "1.5rem" },
    8: { value: "2rem" },
    10: { value: "2.5rem" },
    12: { value: "3rem" },
    16: { value: "4rem" },
    20: { value: "5rem" },
    24: { value: "6rem" },
    /** The app shell's top bar: its height, and where the sticky sidebar starts (`top: "bar"`). */
    bar: { value: "3.5rem" },
});

/**
 * Raw tokens: everything but color (`colors.ts`). Square corners are the identity, so
 * `radii` only has `none` and `full` (for dots and the switch knob, nothing else).
 */
export const tokens = defineTokens({
    spacing,
    sizes: {
        ...spacing,
        full: { value: "100%" },
        min: { value: "min-content" },
        max: { value: "max-content" },
        fit: { value: "fit-content" },
        screen: { value: "100dvh" },
        /** A single-column form (log in, settings). */
        narrow: { value: "28rem" },
        /** Comfortable line length for reading. */
        prose: { value: "62ch" },
        /** Widest a page's content gets. */
        page: { value: "76rem" },
        /** The app shell's sidebar. */
        sidebar: { value: "16rem" },
        /** A column of facts beside a page's main content (a note's properties and links). */
        rail: { value: "20rem" },
        /** The narrowest a card gets in a grid of them (`minmax(min(100%, var(--sizes-card)), 1fr)`). */
        card: { value: "16rem" },
    },
    fonts: {
        /** Interface text: Recursive, a little casual (see `globalCss`). */
        body: { value: ['"Recursive Variable"', "system-ui", "sans-serif"] },
        /** Titles: Fraunces, soft and wonky. */
        serif: { value: ['"Fraunces Variable"', "Georgia", "serif"] },
        /** Numbers and code: Recursive again, its MONO axis turned on by the `mono` text style. */
        mono: { value: ['"Recursive Variable"', "ui-monospace", "monospace"] },
    },
    fontSizes: {
        xs: { value: "0.75rem" },
        sm: { value: "0.8125rem" },
        md: { value: "0.9375rem" },
        lg: { value: "1.0625rem" },
        xl: { value: "1.375rem" },
        "2xl": { value: "1.75rem" },
        "3xl": { value: "2rem" },
        "4xl": { value: "2.5rem" },
    },
    fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        semibold: { value: "600" },
        bold: { value: "700" },
        heavy: { value: "750" },
        black: { value: "850" },
    },
    letterSpacings: {
        normal: { value: "0em" },
        wide: { value: "0.04em" },
        wider: { value: "0.08em" },
        widest: { value: "0.12em" },
    },
    lineHeights: {
        none: { value: "1" },
        tight: { value: "1.15" },
        snug: { value: "1.3" },
        normal: { value: "1.5" },
        relaxed: { value: "1.65" },
    },
    radii: {
        none: { value: "0" },
        full: { value: "9999px" },
    },
    borderWidths: {
        none: { value: "0" },
        thin: { value: "1px" },
        thick: { value: "2px" },
        heavy: { value: "3px" },
    },
    opacity: {
        disabled: { value: "0.45" },
    },
    zIndex: {
        behind: { value: "-1" },
        base: { value: "0" },
        sticky: { value: "10" },
        /** Above sticky bars: the shell's sidebar when it slides over the page on small screens. */
        overlay: { value: "20" },
    },
    durations: {
        fast: { value: "90ms" },
        normal: { value: "180ms" },
        slow: { value: "360ms" },
    },
    easings: {
        /** Quick start, soft landing: the default for everything. */
        out: { value: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
        /** Overshoots a little: things that pop in (a dice result). */
        spring: { value: "cubic-bezier(0.3, 1.5, 0.5, 1)" },
        linear: { value: "linear" },
    },
    animations: {
        /** A light band sweeping across the current row, forever. */
        scan: { value: "scan 2s linear infinite" },
        /** Shake and flash red: something just took damage. */
        hit: { value: "hit 420ms cubic-bezier(0.2, 0.8, 0.2, 1)" },
        /** Scale in from small: a fresh number. */
        pop: { value: "pop 260ms cubic-bezier(0.3, 1.5, 0.5, 1) both" },
    },
});

export const breakpoints = {
    sm: "40rem",
    md: "54rem",
    lg: "76rem",
};
