import { defineConfig } from "@pandacss/dev";

export default defineConfig({
    presets: ["@pandacss/preset-base", "@pandacss/preset-panda"],
    preflight: true,
    // Only tokens are allowed in style values, so typos fail `bun check`.
    strictTokens: true,
    // Styling goes through css() / cva() only. No styled components: leave
    // `jsxFramework` unset so Panda never generates them (its Solid output targets
    // Solid 1), and ignore style props on JSX elements.
    jsxStyleProps: "none",
    include: ["./app/**/*.{ts,tsx}"],
    // Server code (procedures) has no styles.
    exclude: ["./app/routes/api/**"],
    outdir: "styled-system",
    // Code imports the generated helpers through the tsconfig alias: "@/styled-system/css".
    importMap: "@/styled-system",
    theme: {
        extend: {
            tokens: {
                colors: {
                    brand: { value: "rgb(21, 101, 192)" },
                    title: { value: "rgb(46, 125, 50)" },
                },
            },
        },
    },
});
