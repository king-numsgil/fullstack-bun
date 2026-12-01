import { defineConfig } from "@pandacss/dev";
import { numsgil } from "@numsgil/framework/design/preset.ts";

export default defineConfig({
    // preset-base brings the utilities and conditions; numsgil (the framework's design/) brings
    // every token, the global element styles and the recipes. No preset-panda: its palette
    // and scales would sit next to ours.
    presets: ["@pandacss/preset-base", numsgil],
    preflight: true,
    // Only tokens are allowed in style values, so typos fail `bun check`.
    strictTokens: true,
    // Styling goes through css() / cva() and the recipes only. No styled components: leave
    // `jsxFramework` unset so Panda never generates them (its Solid output targets
    // Solid 1), and ignore style props on JSX elements.
    jsxStyleProps: "none",
    include: ["./app/**/*.{ts,tsx}"],
    // Server code (procedures) has no styles.
    exclude: ["./app/routes/api/**"],
    outdir: "styled-system",
    // Code imports the generated helpers through the tsconfig alias: "@/styled-system/css".
    importMap: "@/styled-system",
});
