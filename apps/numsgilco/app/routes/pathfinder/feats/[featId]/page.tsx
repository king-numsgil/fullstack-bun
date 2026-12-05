import { Title } from "@solidjs/meta";
import { For, Show } from "solid-js";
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

/** /pathfinder/feats/:featId: a feat, plainly, until its page is ported. */
export default function FeatPage(props: RouteProps<"/pathfinder/feats/:featId">) {
    const feat = createLiveQuery(rpc, "rules.feats.get", () => ({ id: props.params.featId }));
    return (
        <article id="feat" class={panel()}>
            <Title>{feat().name} · numsgil.co</Title>
            <h3 class={styles.name}>{feat().name}</h3>
            <div class={styles.tags}>
                <For each={feat().types}>{(type) => <span class={tag()}>{type}</span>}</For>
            </div>
            <Show when={feat().prerequisites}>
                <p class={styles.text}>
                    <b>Prerequisites:</b> {feat().prerequisites}
                </p>
            </Show>
            <p class={styles.text}>
                <b>Benefit:</b> {feat().benefit}
            </p>
        </article>
    );
}
