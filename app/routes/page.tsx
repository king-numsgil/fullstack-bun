import { createSignal } from "solid-js";
import { css } from "@/styled-system/css";

const button = css({
    background: "brand",
    color: "white",
    border: "none",
    borderRadius: "md",
    paddingBlock: "2",
    paddingInline: "4",
    cursor: "pointer",
});

/** "/": lazy, but the build preloads it from the HTML so it arrives with the app. */
export default function Home() {
    const [count, setCount] = createSignal(0);

    return (
        <button id="counter" class={button} onClick={() => setCount((c) => c + 1)}>
            Clicked {count()} times
        </button>
    );
}
