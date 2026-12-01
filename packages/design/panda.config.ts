import { defineConfig } from "@pandacss/dev";
import { numsgil } from "./preset.ts";

// The design system's own Panda build. `bun run lib` generates styled-system/ (what the
// components import as @numsgil/design/css and /recipes) and dist/panda/ (what an app's
// `designSystem: "@numsgil/design"` reads: the preset and the components' styles).
export default defineConfig({
    // preset-base brings the utilities and conditions; numsgil brings every token, the
    // global element styles and the recipes. No preset-panda: its palette would sit next to ours.
    presets: ["@pandacss/preset-base", numsgil],
    strictTokens: true,
    jsxStyleProps: "none",
    include: ["./components/**/*.{ts,tsx}"],
    outdir: "styled-system",
    importMap: "@numsgil/design",
});
