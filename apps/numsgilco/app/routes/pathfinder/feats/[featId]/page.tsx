import { Title } from "@solidjs/meta";
import { For, Loading, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { panel, tag } from "@/styled-system/recipes";
import type { FeatDetail } from "@/server/rules/feats.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { DetailDialog } from "../../_parts/detail.tsx";
import { entryStyles, Prose, Section, SourceLine } from "../../_parts/entry.tsx";
import { featTypeTag } from "../../_parts/tones.ts";
import { currentSearch } from "../../_parts/url-state.ts";

const styles = {
    grid: css({
        display: "grid",
        gap: "1.5",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        sm: { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
    }),
    card: css({
        display: "grid",
        gap: "1",
        padding: "2",
        color: "fg",
        textDecoration: "none",
        fontSize: "sm",
        fontWeight: "semibold",
        _hover: { borderColor: "accent", background: "raised", color: "fg" },
    }),
};

/** Links to related feats. They open over this one; Back returns to it. */
function FeatLinks(props: {
    label: string;
    feats: { id: string; name: string; types: string[]; note?: string | null }[];
}) {
    return (
        <Show when={props.feats.length > 0}>
            <hr class={entryStyles.rule} />
            <Section label={`${props.label} (${props.feats.length})`}>
                <div class={styles.grid}>
                    <For each={props.feats}>
                        {(feat) => (
                            <Link
                                href={`/pathfinder/feats/${feat.id}${currentSearch()}` as `/pathfinder/feats/${string}`}
                                class={`${panel({ marker: "none" })} ${styles.card}`}
                            >
                                <span>
                                    {feat.name}
                                    {feat.note ? ` (${feat.note})` : ""}
                                </span>
                                <Show when={feat.types.length > 0}>
                                    <span class={entryStyles.tags}>
                                        <For each={feat.types}>
                                            {(type) => <span class={featTypeTag(type)}>{type}</span>}
                                        </For>
                                    </span>
                                </Show>
                            </Link>
                        )}
                    </For>
                </div>
            </Section>
        </Show>
    );
}

function Feat(props: { feat: FeatDetail }) {
    const feat = () => props.feat;
    return (
        <>
            <div class={entryStyles.tags}>
                <For each={feat().types}>{(type) => <span class={featTypeTag(type)}>{type}</span>}</For>
                <Show when={feat().multiples}>
                    <span class={tag({ tone: "muted" })}>Can be taken more than once</span>
                </Show>
            </div>
            <Prose sections={feat().prose} />
            <FeatLinks label="Requires" feats={feat().requires} />
            <FeatLinks label="Required by" feats={feat().requiredBy} />
            <hr class={entryStyles.rule} />
            <SourceLine sources={feat().sources} fallback={feat().source} link={feat().link} />
        </>
    );
}

/** /pathfinder/feats/:featId: a feat, in a dialog over the list. */
export default function FeatPage(props: RouteProps<"/pathfinder/feats/:featId">) {
    const feat = createLiveQuery(rpc, "rules.feats.get", () => ({ id: props.params.featId }));
    return (
        <Loading fallback={null}>
            <Title>{feat().name} · numsgil.co</Title>
            <DetailDialog id="feat" listPath="/pathfinder/feats" title={feat().name}>
                <Feat feat={feat()} />
            </DetailDialog>
        </Loading>
    );
}
