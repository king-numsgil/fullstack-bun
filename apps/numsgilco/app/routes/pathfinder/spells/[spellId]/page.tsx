import { Title } from "@solidjs/meta";
import { For } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { panel, tag } from "@/styled-system/recipes";
import { rpc } from "@/app/rpc.ts";

const styles = {
    name: css({ margin: "0" }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1" }),
    text: css({ textStyle: "prose", whiteSpace: "pre-line", margin: "0" }),
};

/** /pathfinder/spells/:spellId: a spell, plainly, until its page is ported. */
export default function SpellPage(props: RouteProps<"/pathfinder/spells/:spellId">) {
    const spell = createLiveQuery(rpc, "rules.spells.get", () => ({ id: props.params.spellId }));
    return (
        <article id="spell" class={panel()}>
            <Title>{spell().name} · numsgil.co</Title>
            <h3 class={styles.name}>{spell().name}</h3>
            <div class={styles.tags}>
                {spell().school && <span class={tag()}>{spell().school?.name}</span>}
                <For each={spell().classes}>
                    {(entry) => (
                        <span class={tag({ tone: "muted" })}>
                            {entry.name} {entry.level}
                        </span>
                    )}
                </For>
            </div>
            <p class={styles.text}>{spell().description}</p>
        </article>
    );
}
