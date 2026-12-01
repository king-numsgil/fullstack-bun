import { defineTextStyles } from "@pandacss/dev";

/**
 * The type system, as Panda text styles (`textStyle: "label"`). The "Field Manual" rule:
 * the interface speaks in tracked uppercase (labels, headings, buttons), what you read is
 * in the serif (titles, prose), and numbers are mono.
 */
export const textStyles = defineTextStyles({
    /** Page and record titles: Fraunces with its soft, wonky shapes. Set a `fontSize` with it. */
    title: {
        value: {
            fontFamily: "serif",
            fontWeight: "bold",
            lineHeight: "tight",
            letterSpacing: "normal",
            textTransform: "none",
            fontVariationSettings: '"SOFT" 100, "WONK" 1',
        },
    },
    /** Section headings inside the interface: small, heavy, tracked uppercase. */
    heading: {
        value: {
            fontFamily: "body",
            fontSize: "sm",
            fontWeight: "heavy",
            lineHeight: "tight",
            letterSpacing: "widest",
            textTransform: "uppercase",
            fontVariationSettings: '"CASL" 0',
        },
    },
    /** Form labels, table headers, buttons, tags: like `heading`, smaller. */
    label: {
        value: {
            fontFamily: "body",
            fontSize: "xs",
            fontWeight: "bold",
            lineHeight: "snug",
            letterSpacing: "widest",
            textTransform: "uppercase",
            fontVariationSettings: '"CASL" 0',
        },
    },
    /** Long reading (notes, descriptions): the serif, larger, airy. */
    prose: {
        value: {
            fontFamily: "serif",
            fontSize: "lg",
            lineHeight: "relaxed",
            fontVariationSettings: '"SOFT" 50',
        },
    },
    /** Numbers, ids, code: Recursive's mono axis, half casual, digits lined up. */
    mono: {
        value: {
            fontFamily: "mono",
            fontVariationSettings: '"MONO" 1, "CASL" 0.5',
            fontVariantNumeric: "tabular-nums",
        },
    },
});
