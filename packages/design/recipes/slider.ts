import { defineRecipe } from "@pandacss/dev";

/**
 * A range input (`<input type="range">`): a thin square track filled in accent up to the
 * thumb, and a square thumb. The fill reads `--slider-fill` (a percentage), which the code
 * sets inline as the value moves: browsers other than Firefox draw no filled part of their own.
 */
export const slider = defineRecipe({
    className: "slider",
    base: {
        appearance: "none",
        width: "full",
        height: "5",
        margin: "0",
        background: "transparent",
        cursor: "pointer",
        "--slider-fill": "0%",
        _disabled: { cursor: "default", opacity: "0.6" },
        _focusVisible: { outlineOffset: "0.5" },
        "&::-webkit-slider-runnable-track": {
            height: "1.5",
            background:
                "linear-gradient(to right, var(--colors-accent) var(--slider-fill), var(--colors-raised) var(--slider-fill))",
        },
        "&::-moz-range-track": { height: "1.5", background: "raised" },
        "&::-moz-range-progress": { height: "1.5", background: "accent" },
        "&::-webkit-slider-thumb": {
            appearance: "none",
            width: "3.5",
            height: "3.5",
            marginTop: "-1",
            background: "fg",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "bg",
            borderRadius: "0",
            transitionProperty: "background",
            transitionDuration: "fast",
        },
        "&::-moz-range-thumb": {
            width: "3.5",
            height: "3.5",
            background: "fg",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "bg",
            borderRadius: "0",
        },
        "&:hover::-webkit-slider-thumb, &:active::-webkit-slider-thumb": { background: "accent" },
        "&:hover::-moz-range-thumb, &:active::-moz-range-thumb": { background: "accent" },
    },
});
