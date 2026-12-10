import { createSignal, For } from "solid-js";
import { Lightbox, type LightboxImage } from "@numsgil/design";
import goblinPng from "@numsgil/design/assets/goblin-512.png";
import goblinMaskable from "@numsgil/design/assets/goblin-maskable-512.png";
import goblinSvg from "@numsgil/design/assets/goblin.svg";
import { css } from "@/styled-system/css";
import { bareButton, panel } from "@/styled-system/recipes";

const styles = {
    row: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    thumb: css({ width: "24", height: "24", objectFit: "cover", display: "block" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

const pictures: LightboxImage[] = [
    { src: goblinSvg, alt: "The goblin, drawn", full: goblinSvg },
    { src: goblinPng, alt: "The goblin at 512 px", full: goblinPng },
    { src: goblinMaskable, alt: "The goblin on its app icon's ground" },
];
const captions = ["The SVG the logo is drawn from.", "Rendered from the SVG.", "No full size: no button for it."];

/** Lightbox: pictures over the whole screen, with arrows, swipes and an info panel. */
export function LightboxSection() {
    const [shown, setShown] = createSignal<number | null>(null);
    return (
        <section class={panel()}>
            <h3>Lightbox</h3>
            <div class={styles.row}>
                <For each={pictures}>
                    {(picture, index) => (
                        <button
                            type="button"
                            class={bareButton()}
                            id={`sg-lightbox-${index()}`}
                            aria-label={`Open ${picture.alt}`}
                            onClick={() => setShown(index())}
                        >
                            <img class={styles.thumb} src={picture.src} alt="" />
                        </button>
                    )}
                </For>
            </div>
            <p class={styles.hint}>
                Left and Right, a swipe, or the arrows move between them; Escape, Back on Android or a click on the
                close button closes it. ⓘ shows a panel about the picture. Pinch zoom is off while it is open.
            </p>
            <Lightbox
                id="sg-lightbox"
                images={pictures}
                index={shown()}
                onIndex={setShown}
                info={(index) => <p>{captions[index]}</p>}
            />
        </section>
    );
}
