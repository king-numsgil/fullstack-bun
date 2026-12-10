import { createSignal } from "solid-js";
import { toast, Toaster } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, panel } from "@/styled-system/recipes";

const styles = {
    row: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

/** Toaster (where they show) and toast() (one message, with a button or not, in three tones). */
export function Toasts() {
    const [crates, setCrates] = createSignal(12);
    function smash() {
        setCrates((count) => count - 1);
        toast({
            message: "The king's throne lost a crate.",
            action: { label: "Undo", run: () => setCrates((count) => count + 1) },
        });
    }
    return (
        <section class={panel()}>
            <h3>Toasts</h3>
            <div class={styles.row}>
                <button type="button" class={button()} onClick={smash}>
                    Smash a crate
                </button>
                <button
                    type="button"
                    class={button({ tone: "ghost" })}
                    onClick={() => toast({ message: "The court is restless.", tone: "warning" })}
                >
                    Warning
                </button>
                <button
                    type="button"
                    class={button({ tone: "ghost" })}
                    onClick={() => toast({ message: "The ladle is missing.", tone: "danger", duration: null })}
                >
                    Danger, until closed
                </button>
            </div>
            <p class={styles.hint}>
                The throne has {crates()} crates. A toast stays 6 s (10 s with a button), longer while the pointer or
                the focus is on it; three at most.
            </p>
            <Toaster />
        </section>
    );
}
