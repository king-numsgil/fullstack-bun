// The theme's colors inside a ```svg drawing. An SVG shown as an image cannot see the page's
// CSS variables, so each one carries a copy: `var(--accent)` and the others, in both themes
// (`prefers-color-scheme` in an image follows the page's theme), and `currentColor` as the
// text's color. The values are the design system's; the list a model reads (fs/tool.ts) is
// made here too, so neither can name a color the other does not have.
import { palette } from "@numsgil/design/palette";

type ColorName = keyof typeof palette;

/** What each color is for, as the model drawing with it is told. */
const USES: Record<ColorName, string> = {
    fg: "text and main lines",
    muted: "secondary text and lines",
    line: "faint rules and grids",
    bg: "the page behind the drawing",
    surface: "a box on the page",
    raised: "a box that stands out more",
    accent: "green, the main highlight",
    "accent-ink": "text on accent",
    "accent-soft": "a faint green fill",
    "accent-deep": "a deeper green",
    gold: "warnings, a second highlight",
    "gold-soft": "a faint gold fill",
    danger: "red",
    "danger-soft": "a faint red fill",
    rose: "pink, for telling things apart",
    sky: "blue, the same",
};

const NAMES = Object.keys(USES) as ColorName[];

const declarations = (theme: "dark" | "light") => NAMES.map((name) => `--${name}:${palette[name][theme]}`).join(";");

/**
 * The colors as a <style> to put first in an <svg>. `:where()` weighs nothing, so whatever the
 * drawing's own styles say wins. `text`: whether `currentColor` becomes the text's color.
 */
export function colorStyle({ text }: { text: boolean }): string {
    return (
        `<style>:where(:root){${declarations("dark")}${text ? ";color:var(--fg)" : ""}}` +
        `@media (prefers-color-scheme:light){:where(:root){${declarations("light")}}}</style>`
    );
}

/** The colors and what each is for, on one line. */
export const COLOR_LIST = NAMES.map((name) => `--${name} (${USES[name]})`).join(", ");
