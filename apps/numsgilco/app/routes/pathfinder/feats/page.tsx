import { Title } from "@solidjs/meta";
import { createMemo, For, Loading, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { dataTable, field } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { openFromList } from "../_parts/detail.tsx";
import { type ActiveFilter, ActiveFilters, Chips, FilterSection, FiltersPanel } from "../_parts/filters.tsx";
import { ListError, ListFooter, ListHead, listStyles, SearchBox } from "../_parts/list-page.tsx";
import { createPagedList, PAGE_SIZE } from "../_parts/paged-list.ts";
import { featTypeTag } from "../_parts/tones.ts";
import { currentSearch, listParam, setParams, textParam } from "../_parts/url-state.ts";

/** A number from the URL, or undefined when absent or not one. */
function numberParam(name: string): number | undefined {
    const text = textParam(name);
    const value = Number(text);
    return text !== "" && Number.isInteger(value) && value >= 0 && value <= 20 ? value : undefined;
}

const styles = {
    numbers: css({ display: "grid", gap: "3" }),
    multiple: css({ color: "muted", fontSize: "xs" }),
};

/** A whole number from 0 to 20, kept in `?name=`. */
function Requirement(props: { id: string; name: string; label: string; hint: string }) {
    const f = field();
    return (
        <div class={f.root}>
            <label class={f.label} for={props.id}>
                {props.label}
            </label>
            <input
                {...noAutofill}
                id={props.id}
                type="number"
                min="0"
                max="20"
                step="1"
                placeholder="Any"
                value={numberParam(props.name) ?? ""}
                onInput={(event) => {
                    const value = event.currentTarget.value;
                    const number = Number(value);
                    if (value === "" || (Number.isInteger(number) && number >= 0 && number <= 20)) {
                        setParams({ [props.name]: value });
                    }
                }}
            />
            <span class={f.hint}>{props.hint}</span>
        </div>
    );
}

/** The feat list's filters, in its panel. */
function FeatFilters() {
    const lookups = createLiveQuery(rpc, "rules.lookups");
    return (
        <>
            <FilterSection label="Type">
                <Chips
                    label="Type"
                    options={lookups().featTypes.map((type): [string, string, string] => [
                        type,
                        type,
                        featTypeTag(type),
                    ])}
                    value={listParam("type")}
                    onChange={(value) => setParams({ type: value })}
                />
            </FilterSection>
            <div class={styles.numbers}>
                <Requirement
                    id="feat-filter-bab"
                    name="maxBab"
                    label="Highest base attack bonus required"
                    hint="Feats needing at most this, or no base attack bonus at all."
                />
                <Requirement
                    id="feat-filter-cl"
                    name="maxCl"
                    label="Highest caster level required"
                    hint="Feats needing at most this, or no caster level at all."
                />
            </div>
        </>
    );
}

/** /pathfinder/feats: every feat, by name, type and what it requires, all in the URL. A feat opens over it. */
export default function FeatsPage() {
    const query = createMemo(() => ({
        name: textParam("q") || undefined,
        types: listParam("type"),
        maxBab: numberParam("maxBab"),
        maxCasterLevel: numberParam("maxCl"),
    }));
    const key = createMemo(() => JSON.stringify(query()));
    const list = createPagedList(key, (offset) => rpc.api.rules.feats.search({ ...query(), limit: PAGE_SIZE, offset }));
    const active = () =>
        (listParam("type").length > 0 ? 1 : 0) +
        (numberParam("maxBab") !== undefined ? 1 : 0) +
        (numberParam("maxCl") !== undefined ? 1 : 0);
    const href = (id: string) => `/pathfinder/feats/${id}${currentSearch()}`;
    /** The filters that are on, each removable from beside the list. */
    const activeFilters = (): ActiveFilter[] => {
        const types = listParam("type");
        const bab = numberParam("maxBab");
        const cl = numberParam("maxCl");
        return [
            ...types.map((type) => ({
                key: `type:${type}`,
                label: type,
                remove: () => setParams({ type: types.filter((t) => t !== type) }),
            })),
            ...(bab === undefined
                ? []
                : [{ key: "maxBab", label: `BAB ≤ ${bab}`, remove: () => setParams({ maxBab: "" }) }]),
            ...(cl === undefined
                ? []
                : [{ key: "maxCl", label: `CL ≤ ${cl}`, remove: () => setParams({ maxCl: "" }) }]),
        ];
    };

    return (
        <section class={listStyles.page}>
            <Title>Feats · numsgil.co</Title>
            <ListHead
                title="Feats"
                noun="feats"
                shown={list.items().length}
                total={list.total()}
                loaded={list.loaded()}
            />
            <div class={listStyles.tools}>
                <SearchBox id="feat-search" label="Search feats by name" />
                <FiltersPanel
                    id="feat-filters"
                    active={active()}
                    onClear={() => setParams({ type: "", maxBab: "", maxCl: "" })}
                >
                    <Loading fallback={<p class={listStyles.dim}>Loading the filters…</p>}>
                        <FeatFilters />
                    </Loading>
                </FiltersPanel>
            </div>
            <ActiveFilters filters={activeFilters()} />
            <Show when={list.failed()}>
                <ListError message="Couldn't load the feats." onRetry={list.retry} />
            </Show>
            <div class={listStyles.scroller}>
                <table
                    id="feats"
                    class={`${dataTable()} ${listStyles.table}`}
                    aria-busy={list.pending() ? "true" : "false"}
                >
                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>Type</th>
                            <th>Prerequisites</th>
                            <th>Source</th>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={list.items()} keyed={(feat) => feat.id}>
                            {(feat) => (
                                <tr onClick={(event) => openFromList(event, href(feat().id))}>
                                    <td>
                                        <Link
                                            href={href(feat().id) as `/pathfinder/feats/${string}`}
                                            class={listStyles.name}
                                        >
                                            {feat().name}
                                        </Link>
                                        <Show when={feat().multiples}>
                                            <span class={styles.multiple} title="Can be taken more than once">
                                                {" "}
                                                *
                                            </span>
                                        </Show>
                                    </td>
                                    <td>
                                        <div class={listStyles.tags}>
                                            <For each={feat().types}>
                                                {(type) => <span class={featTypeTag(type)}>{type}</span>}
                                            </For>
                                        </div>
                                    </td>
                                    <td>
                                        <span class={listStyles.clamp}>{feat().prerequisites ?? "—"}</span>
                                    </td>
                                    <td class={listStyles.dim}>{feat().source}</td>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </div>
            <ListFooter
                sentinel={list.sentinel}
                loadingMore={list.loadingMore()}
                moreFailed={list.moreFailed()}
                onRetry={list.retry}
            >
                <Show when={list.loaded() && !list.failed() && list.items().length === 0}>
                    <p class={listStyles.empty}>No feats match your filters.</p>
                </Show>
            </ListFooter>
            <Outlet />
        </section>
    );
}
