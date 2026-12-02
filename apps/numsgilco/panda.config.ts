import { defineConfig } from "@pandacss/dev";

export default defineConfig({
    // The Numsgil design system (packages/design, built with `panda lib`) brings every token,
    // the global element styles, the recipes, and its components' styles.
    designSystem: "@numsgil/design",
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
