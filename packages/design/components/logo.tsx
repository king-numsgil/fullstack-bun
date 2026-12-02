/// <reference path="../bun-env.d.ts" />
// The reference brings the image-import declarations along when an app type-checks this file.
import goblin from "../assets/goblin.svg";

/** The goblin's width over its height, as cropped in assets/goblin.svg's viewBox (452 × 344). */
const RATIO = 452 / 344;

/**
 * The Numsgil logo: the goblin, in full color (it does not follow `currentColor` or the
 * theme). Sized by its height, since it sits in a line of text. Decorative by default
 * (empty `alt`), so put the name next to it as text, or pass `alt` when it stands alone.
 */
export function Logo(props: { class?: string; height?: number; alt?: string }) {
    const height = () => props.height ?? 28;
    return (
        <img
            class={props.class}
            src={goblin}
            alt={props.alt ?? ""}
            height={height()}
            width={Math.round(height() * RATIO)}
            decoding="async"
        />
    );
}
