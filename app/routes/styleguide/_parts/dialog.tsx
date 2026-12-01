import { createSignal } from "solid-js";
import { css } from "@/styled-system/css";
import { button, dialog, panel } from "@/styled-system/recipes";

const styles = {
    // Clips whatever overflows it: the dialog opened from in here is not clipped anyway.
    cage: css({ overflow: "hidden", display: "grid", gap: "2", justifyItems: "start" }),
    verdict: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

const verdicts: Record<string, string> = {
    depose: "Deposed. Long live the goblin who did it.",
    spare: "Spared. He is suspicious of you now.",
};
const nothing = "Nothing happened. The court pretends not to have noticed.";

/** A modal opened and closed by the platform alone; script only reads the answer. */
export function Dialog() {
    const d = dialog();
    const [verdict, setVerdict] = createSignal("The king sits on his throne of crates.");
    return (
        <section class={panel()}>
            <h3>Dialog</h3>
            <div class={styles.cage}>
                <button type="button" class={button()} commandfor="sg-depose" command="show-modal">
                    Challenge the king
                </button>
                <p id="sg-verdict" class={styles.verdict}>
                    {verdict()}
                </p>
            </div>
            <dialog
                id="sg-depose"
                class={d.root}
                closedby="any"
                aria-labelledby="sg-depose-title"
                onClose={(event) => {
                    const box = event.currentTarget;
                    setVerdict(verdicts[box.returnValue] ?? nothing);
                    // Escape and backdrop clicks leave the last value in place: start clean.
                    box.returnValue = "";
                }}
            >
                <form method="dialog" class={d.content}>
                    <h2 id="sg-depose-title" class={d.title}>
                        Depose the king?
                    </h2>
                    <p>
                        The Brine Court crowns whoever removes the last king. He has eleven guards, a ladle, and a long
                        memory.
                    </p>
                    <div class={d.actions}>
                        <button value="" class={button({ tone: "ghost" })}>
                            Back away
                        </button>
                        <button value="spare" class={button()}>
                            Spare him
                        </button>
                        <button value="depose" class={button({ tone: "danger" })}>
                            Depose
                        </button>
                    </div>
                </form>
            </dialog>
        </section>
    );
}
