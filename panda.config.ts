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
    // Preflight strips every control to bare text; these give plain elements a visible
    // shape again, so pages can use <input>, <button> and <a> without classes.
    globalCss: {
        a: {
            color: "brand",
            textDecoration: "underline",
            textUnderlineOffset: "0.15em",
            _hover: { color: "blue.800" },
        },
        "input, textarea, select": {
            paddingBlock: "1",
            paddingInline: "2",
            borderWidth: "1px",
            borderColor: "gray.400",
            borderRadius: "md",
            background: "white",
            _hover: { borderColor: "gray.500" },
            _disabled: { background: "gray.100", cursor: "not-allowed" },
        },
        button: {
            paddingBlock: "1",
            paddingInline: "3",
            borderWidth: "1px",
            borderColor: "gray.400",
            borderRadius: "md",
            background: "gray.100",
            cursor: "pointer",
            _hover: { background: "gray.200" },
            _active: { background: "gray.300" },
            _disabled: { opacity: "0.5", cursor: "not-allowed" },
        },
        // Keyboard focus only (not mouse clicks), on everything focusable.
        ":focus-visible": {
            outlineWidth: "2px",
            outlineStyle: "solid",
            outlineColor: "brand",
            outlineOffset: "2px",
        },
    },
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
