import { ArrowDown } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { createMemo, For, Loading, Show } from "solid-js";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { bareButton, dataTable, tag } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { openFromList } from "../_parts/detail.tsx";
import { type ActiveFilter, ActiveFilters, Chips, FilterSection, FiltersPanel, PickList } from "../_parts/filters.tsx";
import { ListError, ListFooter, ListHead, listStyles, SearchBox } from "../_parts/list-page.tsx";
import { createPagedList, PAGE_SIZE } from "../_parts/paged-list.ts";
import { schoolTag } from "../_parts/tones.ts";
import { currentSearch, listParam, setParams, textParam } from "../_parts/url-state.ts";

/** Each filter's URL parameter, as in the old app (and its API). */
const PARAMS = {
    levels: "level",
    schools: "school",
    subschools: "subschool",
    descriptors: "descriptor",
    class: "class",
    domain: "domain",
    subdomain: "subdomain",
    bloodline: "bloodline",
    patron: "patron",
    mystery: "mystery",
    discipline: "discipline",
} as const;
type FilterKey = keyof typeof PARAMS;
const FILTER_KEYS = Object.keys(PARAMS) as FilterKey[];

/** The long lists, each a PickList: [filter, its label, what the lookups call it]. */
const SOURCES = [
    ["class", "Class", "classes"],
    ["domain", "Domain", "domains"],
    ["subdomain", "Subdomain", "subdomains"],
    ["bloodline", "Bloodline", "bloodlines"],
    ["patron", "Patron", "patrons"],
    ["mystery", "Mystery", "mysteries"],
    ["discipline", "Psychic discipline", "disciplines"],
] as const;

/** A level chip's text: level 0 by name. */
const levelName = (level: number) => (level === 0 ? "Cantrips / Orisons (0)" : String(level));

const filterValue = (key: FilterKey): string[] => listParam(PARAMS[key]);
const sort = (): "name" | "level" => (textParam("sort") === "level" ? "level" : "name");

const styles = {
    sortButton: css({ display: "inline-flex", alignItems: "center", gap: "1", textStyle: "label", color: "muted" }),
};

/** The spell list's filters, in its panel. */
function SpellFilters() {
    const lookups = createLiveQuery(rpc, "rules.lookups");
    const set = (key: FilterKey) => (value: string[]) => setParams({ [PARAMS[key]]: value });
    /** Subdomains of the chosen domains, or every one when none is chosen. */
    const subdomains = createMemo(() => {
        const chosen = filterValue("domain");
        const domains = chosen.length
            ? lookups().domains.filter((domain) => chosen.includes(domain.id))
            : lookups().domains;
        const seen = new Map<string, { id: string; name: string }>();
        for (const domain of domains) {
            for (const subdomain of domain.subdomains) seen.set(subdomain.id, subdomain);
        }
        return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
    });
    const options = (list: (typeof SOURCES)[number][2]) => (list === "subdomains" ? subdomains() : lookups()[list]);
    return (
        <>
            <FilterSection label="Level">
                <Chips
                    label="Level"
                    layout="levels"
                    options={[...Array(10).keys()].map((level): [string, string] => [String(level), levelName(level)])}
                    value={filterValue("levels")}
                    onChange={set("levels")}
                />
            </FilterSection>
            <FilterSection label="School">
                <Chips
                    label="School"
                    options={lookups().schools.map((school): [string, string, string] => [
                        school.id,
                        school.name,
                        schoolTag(school.name),
                    ])}
                    value={filterValue("schools")}
                    onChange={set("schools")}
                />
            </FilterSection>
            <FilterSection label="Subschool" for="spell-filter-subschool">
                <PickList
                    id="spell-filter-subschool"
                    placeholder="Any subschool"
                    options={lookups().subschools}
                    value={filterValue("subschools")}
                    onChange={set("subschools")}
                />
            </FilterSection>
            <FilterSection label="Descriptor" for="spell-filter-descriptor">
                <PickList
                    id="spell-filter-descriptor"
                    placeholder="Any descriptor"
                    options={lookups().descriptors.map((name) => ({ id: name, name }))}
                    value={filterValue("descriptors")}
                    onChange={set("descriptors")}
                />
            </FilterSection>
            <For each={SOURCES}>
                {([key, label, list]) => (
                    <FilterSection label={label} for={`spell-filter-${key}`}>
                        <PickList
                            id={`spell-filter-${key}`}
                            placeholder={`Any ${label.toLowerCase()}`}
                            options={options(list)}
                            value={filterValue(key)}
                            onChange={set(key)}
                        />
                    </FilterSection>
                )}
            </For>
        </>
    );
}

/** The panel's filters that are on, by name, each removable from beside the list. */
function SpellActiveFilters() {
    const lookups = createLiveQuery(rpc, "rules.lookups");
    const names = createMemo(() => {
        const all = lookups();
        const map = new Map<string, string>();
        for (const list of [
            all.schools,
            all.subschools,
            all.classes,
            all.domains,
            all.bloodlines,
            all.patrons,
            all.mysteries,
            all.disciplines,
        ]) {
            for (const entry of list) map.set(entry.id, entry.name);
        }
        for (const domain of all.domains) {
            for (const subdomain of domain.subdomains) map.set(subdomain.id, subdomain.name);
        }
        return map;
    });
    const label = (key: FilterKey, value: string) => {
        const name = names().get(value) ?? value;
        if (key === "levels") return value === "0" ? "Cantrips" : `Level ${value}`;
        const source = SOURCES.find(([sourceKey]) => sourceKey === key);
        return source ? `${source[1]}: ${name}` : name;
    };
    const filters = (): ActiveFilter[] =>
        FILTER_KEYS.flatMap((key) =>
            filterValue(key).map((value) => ({
                key: `${key}:${value}`,
                label: label(key, value),
                remove: () => setParams({ [PARAMS[key]]: filterValue(key).filter((v) => v !== value) }),
            })),
        );
    return <ActiveFilters filters={filters()} />;
}

/** A column header that sorts by it. */
function SortHeader(props: { label: string; column: "name" | "level"; title?: string }) {
    return (
        <th aria-sort={sort() === props.column ? "ascending" : undefined} title={props.title}>
            <button
                type="button"
                class={`${bareButton()} ${styles.sortButton}`}
                onClick={() => setParams({ sort: props.column === "name" ? "" : props.column })}
            >
                {props.label}
                <Show when={sort() === props.column}>
                    <ArrowDown size={12} aria-hidden="true" />
                </Show>
            </button>
        </th>
    );
}

/**
 * /pathfinder/spells: every spell, filtered by name, level, school, descriptor and the lists
 * that grant it, sorted by name or lowest level; all of it in the URL. A spell opens over it.
 */
export default function SpellsPage() {
    const query = createMemo(() => ({
        name: textParam("q") || undefined,
        levels: filterValue("levels").map(Number),
        schools: filterValue("schools"),
        subschools: filterValue("subschools"),
        descriptors: filterValue("descriptors"),
        class: filterValue("class"),
        domain: filterValue("domain"),
        subdomain: filterValue("subdomain"),
        bloodline: filterValue("bloodline"),
        patron: filterValue("patron"),
        mystery: filterValue("mystery"),
        discipline: filterValue("discipline"),
        sort: sort(),
    }));
    const key = createMemo(() => JSON.stringify(query()));
    const list = createPagedList(key, (offset) =>
        rpc.api.rules.spells.search({ ...query(), limit: PAGE_SIZE, offset }),
    );
    const active = () => FILTER_KEYS.filter((filter) => filterValue(filter).length > 0).length;
    const href = (id: string) => `/pathfinder/spells/${id}${currentSearch()}`;

    return (
        <section class={listStyles.page}>
            <Title>Spells · numsgil.co</Title>
            <ListHead
                title="Spells"
                noun="spells"
                shown={list.items().length}
                total={list.total()}
                loaded={list.loaded()}
            />
            <div class={listStyles.tools}>
                <SearchBox id="spell-search" label="Search spells by name" />
                <FiltersPanel
                    id="spell-filters"
                    active={active()}
                    onClear={() => setParams(Object.fromEntries(FILTER_KEYS.map((filter) => [PARAMS[filter], ""])))}
                >
                    <Loading fallback={<p class={listStyles.dim}>Loading the filters…</p>}>
                        <SpellFilters />
                    </Loading>
                </FiltersPanel>
            </div>
            <Loading fallback={null}>
                <SpellActiveFilters />
            </Loading>
            <Show when={list.failed()}>
                <ListError message="Couldn't load the spells." onRetry={list.retry} />
            </Show>
            <div class={listStyles.scroller}>
                <table
                    id="spells"
                    class={`${dataTable()} ${listStyles.table}`}
                    aria-busy={list.pending() ? "true" : "false"}
                >
                    <thead>
                        <tr>
                            <SortHeader label="Name" column="name" />
                            <SortHeader
                                label="Level"
                                column="level"
                                title="The lowest level among the chosen lists, or any list when none is chosen"
                            />
                            <th>School</th>
                            <th>Descriptors</th>
                            <th>Source</th>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={list.items()} keyed={(spell) => spell.id}>
                            {(spell) => (
                                <tr onClick={(event) => openFromList(event, href(spell().id))}>
                                    <td>
                                        <Link
                                            href={href(spell().id) as `/pathfinder/spells/${string}`}
                                            class={listStyles.name}
                                        >
                                            {spell().name}
                                        </Link>
                                    </td>
                                    <td data-num>{spell().level ?? "—"}</td>
                                    <td>
                                        <Show
                                            when={spell().school}
                                            fallback={<span class={listStyles.dim}>see text</span>}
                                        >
                                            {(school) => <span class={schoolTag(school())}>{school()}</span>}
                                        </Show>
                                        <Show when={spell().subschool}>
                                            <div class={listStyles.dim}>{spell().subschool}</div>
                                        </Show>
                                    </td>
                                    <td>
                                        <div class={listStyles.tags}>
                                            <For each={spell().descriptors}>
                                                {(descriptor) => (
                                                    <span class={tag({ tone: "muted" })}>{descriptor}</span>
                                                )}
                                            </For>
                                        </div>
                                    </td>
                                    <td class={listStyles.dim}>{spell().sourcebook}</td>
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
                    <p class={listStyles.empty}>No spells match your filters.</p>
                </Show>
            </ListFooter>
            <Outlet />
        </section>
    );
}
