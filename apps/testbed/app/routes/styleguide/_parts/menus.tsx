import { createSignal } from "solid-js";
import { Combobox, CommandPalette, Menu, type PaletteGroup } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { menu, panel } from "@/styled-system/recipes";

const styles = {
    row: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "3" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
    combo: css({ width: "[16rem]" }),
};

const PLACES = ["The Salt Marches", "Hollowmere", "The Ashen Court", "Greywater Keep", "Thornwick"];
const PEOPLE = ["Aldric the Pale", "Mother Sorrel", "Captain Ines Vey"];

/** What the demo palette finds: names that contain the text. */
async function searchDemo(text: string): Promise<PaletteGroup[]> {
    const match = (name: string) => name.toLowerCase().includes(text.toLowerCase());
    const href = (name: string) => `#${name.toLowerCase().replace(/\W+/g, "-")}`;
    return [
        { title: "Places", items: PLACES.filter(match).map((name) => ({ href: href(name), label: name })) },
        {
            title: "People",
            items: PEOPLE.filter(match).map((name) => ({ href: href(name), label: name, hint: "NPC" })),
        },
    ];
}

/** What the demo palette offers before anything is typed. */
async function suggestDemo(): Promise<PaletteGroup[]> {
    return [{ title: "Recent", items: PLACES.slice(0, 3).map((name) => ({ href: `#${name}`, label: name })) }];
}

/** Menu (a dropdown under its button), CommandPalette (Ctrl+K, search everything), Combobox. */
export function Menus() {
    const m = menu();
    const [picked, setPicked] = createSignal("nothing yet");
    const [town, setTown] = createSignal<string | null>(null);
    return (
        <section class={panel()}>
            <h3>Menus</h3>
            <div class={styles.row}>
                <Menu id="sg-menu" trigger="The Salt Marches ▾">
                    <div class={m.heading}>Spaces</div>
                    <a class={m.item} href="#salt" aria-current="page">
                        The Salt Marches
                    </a>
                    <a class={m.item} href="#hollow">
                        Hollowmere
                    </a>
                    <hr class={m.separator} />
                    <button type="button" class={m.item} onClick={() => setPicked("New space")}>
                        New space <span class={m.hint}>N</span>
                    </button>
                </Menu>
                <CommandPalette
                    search={searchDemo}
                    suggest={suggestDemo}
                    go={(href) => setPicked(href)}
                    placeholder="Places, people…"
                />
                <p class={styles.hint}>Picked: {picked()}. The palette also opens with Ctrl+K.</p>
            </div>
            <div class={styles.row}>
                <div class={styles.combo}>
                    <Combobox<string>
                        id="sg-combobox"
                        label="Home town"
                        value={town()}
                        placeholder="No home town"
                        none="No home town"
                        searchPlaceholder="Find a place…"
                        key={(name) => name}
                        text={(name) => name}
                        hint={(name) => (name.startsWith("The ") ? "Region" : "Town")}
                        options={(text) => PLACES.filter((name) => name.toLowerCase().includes(text.toLowerCase()))}
                        onChange={setTown}
                    />
                </div>
                <p class={styles.hint}>Combobox: a searchable select. Home town: {town() ?? "none"}.</p>
            </div>
        </section>
    );
}
