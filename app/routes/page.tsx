import { createSignal } from "solid-js";
import { css } from "@/styled-system/css";
import { button, panel } from "@/styled-system/recipes";

const styles = {
    intro: css({ maxWidth: "prose", "& p": { textStyle: "prose", margin: "0" } }),
};

/** "/": lazy, but the build preloads it from the HTML so it arrives with the app. */
export default function Home() {
    const [count, setCount] = createSignal(0);

    return (
        <section class={`${panel()} ${styles.intro}`}>
            <h2>A testbed for the framework</h2>
            <p>Todos to exercise routing, live queries and auth; a style guide for the design system.</p>
            <div>
                <button
                    id="counter"
                    type="button"
                    class={button({ tone: "primary" })}
                    onClick={() => setCount((c) => c + 1)}
                >
                    Clicked {count()} times
                </button>
            </div>
        </section>
    );
}
