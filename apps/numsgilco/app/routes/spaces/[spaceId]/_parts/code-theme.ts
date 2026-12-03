// How code looks in a rendered note: the blocks' ground and the colors of server/highlight.ts's
// tokens (Lezer's tok-* classes). Catppuccin (https://catppuccin.com/palette): Mocha in the
// dark theme, Latte in the light one, after its style guide (keywords mauve, strings green,
// numbers peach, types yellow, definitions blue, operators sky, comments overlay2).
// Swapping the theme is this file only.
import { css } from "@/styled-system/css";

// Each color: Mocha's in the dark theme (base), Latte's in the light one. Literals, not a
// helper: Panda reads them when it builds the CSS.
const palette = {
    base: { base: "[#1e1e2e]", _light: "[#eff1f5]" },
    mantle: { base: "[#181825]", _light: "[#e6e9ef]" },
    surface0: { base: "[#313244]", _light: "[#ccd0da]" },
    text: { base: "[#cdd6f4]", _light: "[#4c4f69]" },
    overlay2: { base: "[#9399b2]", _light: "[#7c7f93]" },
    mauve: { base: "[#cba6f7]", _light: "[#8839ef]" },
    green: { base: "[#a6e3a1]", _light: "[#40a02b]" },
    peach: { base: "[#fab387]", _light: "[#fe640b]" },
    yellow: { base: "[#f9e2af]", _light: "[#df8e1d]" },
    blue: { base: "[#89b4fa]", _light: "[#1e66f5]" },
    sky: { base: "[#89dceb]", _light: "[#04a5e5]" },
    teal: { base: "[#94e2d5]", _light: "[#179299]" },
    red: { base: "[#f38ba8]", _light: "[#d20f39]" },
    pink: { base: "[#f5c2e7]", _light: "[#ea76cb]" },
    lavender: { base: "[#b4befe]", _light: "[#7287fd]" },
} as const;

export const codeTheme = css({
    "& pre": { background: palette.base, color: palette.text, borderColor: palette.surface0 },
    // An attachment's name above its code.
    "& .md-file": { background: palette.mantle, borderColor: palette.surface0 },
    "& .md-file > figcaption": { color: palette.text },

    "& .tok-keyword": { color: palette.mauve },
    "& .tok-operator": { color: palette.sky },
    "& .tok-punctuation": { color: palette.overlay2 },
    "& .tok-string": { color: palette.green },
    "& .tok-string2": { color: palette.pink },
    "& .tok-number, & .tok-bool, & .tok-atom, & .tok-literal": { color: palette.peach },
    "& .tok-comment": { color: palette.overlay2, fontStyle: "italic" },
    "& .tok-typeName, & .tok-className, & .tok-namespace": { color: palette.yellow },
    "& .tok-macroName": { color: palette.red },
    "& .tok-propertyName": { color: palette.lavender },
    "& .tok-variableName2": { color: palette.red },
    "& .tok-definition": { color: palette.blue },
    "& .tok-labelName, & .tok-meta": { color: palette.teal },
    "& .tok-invalid": { color: palette.red },
    "& .tok-heading": { color: palette.red, fontWeight: "bold" },
    "& .tok-strong": { fontWeight: "bold" },
    "& .tok-emphasis": { fontStyle: "italic" },
    "& .tok-link, & .tok-url": { color: palette.blue },
});
