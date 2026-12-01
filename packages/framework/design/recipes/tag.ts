import { defineRecipe } from "@pandacss/dev";

/** A small outlined label in mono caps. `muted` is dashed, for tags that are a status, not content. */
export const tag = defineRecipe({
    className: "tag",
    base: {
        display: "inline-flex",
        alignItems: "center",
        paddingInline: "2",
        paddingBlock: "0.5",
        textStyle: "mono",
        fontSize: "xs",
        fontWeight: "bold",
        lineHeight: "snug",
        letterSpacing: "wide",
        textTransform: "uppercase",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "current",
    },
    variants: {
        tone: {
            accent: { color: "accent" },
            gold: { color: "gold" },
            rose: { color: "rose" },
            sky: { color: "sky" },
            muted: { color: "muted", borderStyle: "dashed" },
        },
    },
    defaultVariants: { tone: "accent" },
});
