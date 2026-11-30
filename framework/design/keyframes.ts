import { defineKeyframes } from "@pandacss/dev";

/** Used through the `animations` tokens (`animation: "scan"`), not by name. */
export const keyframes = defineKeyframes({
    scan: {
        from: { backgroundPosition: "200% 0" },
        to: { backgroundPosition: "-200% 0" },
    },
    hit: {
        "0%": { backgroundColor: "var(--colors-danger-soft)", transform: "translateX(0)" },
        "20%": { transform: "translateX(-3px)" },
        "40%": { transform: "translateX(3px)" },
        "60%": { transform: "translateX(-1px)" },
        "100%": { transform: "translateX(0)" },
    },
    pop: {
        from: { transform: "scale(0.4)", opacity: "0" },
        to: { transform: "scale(1)", opacity: "1" },
    },
});
