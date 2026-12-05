import { defineGlobalStyles } from "@pandacss/dev";
import { buttonBase } from "./recipes/button.ts";
import { inputBase } from "./recipes/field.ts";

/**
 * Styles for plain elements. Preflight strips every control down to bare text; these give
 * them the Numsgil look again, so a page can use `<button>`, `<input>`, `<a>` or `<h1>`
 * without a class and still fit in. Recipes (`button({ tone: "primary" })`) sit in a later
 * cascade layer and win over these.
 */
export const globalCss = defineGlobalStyles({
    html: {
        colorScheme: "dark",
        _light: { colorScheme: "light" },
        background: "bg",
        WebkitFontSmoothing: "antialiased",
        // A thin scrollbar in the theme's colors. No reserved gutter: a page that does not scroll
        // shows no empty strip, and the page shifts by the scrollbar's width when a modal hides it.
        scrollbarWidth: "thin",
        scrollbarColor: "{colors.line} transparent",
    },
    // While a modal dialog is open, only it scrolls: the page under it stays put. Its own
    // scrolling stops at its ends instead of carrying on to the page.
    "html:has(dialog:modal)": { overflow: "hidden" },
    dialog: { overscrollBehavior: "contain" },
    body: {
        minHeight: "screen",
        background: "bg",
        color: "fg",
        fontFamily: "body",
        fontSize: "md",
        lineHeight: "normal",
        fontVariationSettings: '"CASL" 0.25',
    },
    "h1, h2": { textStyle: "title", textWrap: "balance" },
    h1: { fontSize: "3xl" },
    h2: { fontSize: "2xl" },
    h3: { textStyle: "heading" },
    a: {
        color: "accent",
        textDecoration: "underline",
        textUnderlineOffset: "0.15em",
        transitionProperty: "color",
        transitionDuration: "fast",
        _hover: { color: "fg" },
    },
    "code, kbd, samp, pre": { textStyle: "mono", fontSize: "0.95em" },
    "::selection": { background: "accent.soft" },
    "input:not([type=checkbox], [type=radio], [type=range]), textarea, select": inputBase,
    "input[type=checkbox], input[type=radio]": { accentColor: "accent", width: "4", height: "4" },
    button: buttonBase,
    ":focus-visible": {
        outlineWidth: "thick",
        outlineStyle: "solid",
        outlineColor: "accent",
        outlineOffset: "0.5",
    },
    // Motion is part of the look, but never for people who asked their OS for less of it.
    "@media (prefers-reduced-motion: reduce)": {
        "*, *::before, *::after": {
            animationDuration: "0.01ms !important",
            animationIterationCount: "1 !important",
            transitionDuration: "0.01ms !important",
        },
    },
});
