import { For, Show, type Element as SolidElement } from "solid-js";
import { css } from "@/styled-system/css";

// The pieces a spell and a feat show alike: labeled facts, the text, and the source line.

export const entryStyles = {
    tags: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5" }),
    facts: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        sm: { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
        margin: "0",
    }),
    label: css({ textStyle: "label", fontSize: "xs", color: "muted", margin: "0" }),
    value: css({ fontSize: "sm", margin: "0" }),
    rule: css({
        margin: "0",
        borderWidth: "[0]",
        borderTopWidth: "thin",
        borderTopStyle: "solid",
        borderTopColor: "line",
    }),
    source: css({ color: "muted", fontSize: "xs", textAlign: "end", margin: "0" }),
};

const prose = css({
    textStyle: "prose",
    fontSize: "sm",
    display: "grid",
    gap: "2",
    "& p, & ul, & ol, & table": { margin: "0" },
    "& ul, & ol": { paddingInlineStart: "5" },
    // A wide table scrolls on its own instead of widening the dialog.
    "& table": { display: "block", overflowX: "auto", borderCollapse: "collapse", fontSize: "xs" },
    "& th, & td": {
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        paddingInline: "2",
        paddingBlock: "1",
        textAlign: "start",
    },
});

/** "Casting time: 1 standard action", as one cell of a facts grid; nothing when there is no value. */
export function Fact(props: { label: string; value: string | null | undefined }) {
    return (
        <Show when={props.value}>
            <div>
                <dt class={entryStyles.label}>{props.label}</dt>
                <dd class={entryStyles.value}>{props.value}</dd>
            </div>
        </Show>
    );
}

/** A titled block (no title: none shown). */
export function Section(props: { label?: string | null; children?: SolidElement }) {
    return (
        <section class={css({ display: "grid", gap: "1.5" })}>
            <Show when={props.label}>
                <h3 class={entryStyles.label}>{props.label}</h3>
            </Show>
            {props.children}
        </section>
    );
}

/** The text sections, rendered by the server (`server/rules/prose.ts`). */
export function Prose(props: { sections: { label: string | null; html: string }[] }) {
    return (
        <For each={props.sections}>
            {(section) => (
                <Section label={section.label}>
                    <div class={prose} innerHTML={section.html} />
                </Section>
            )}
        </For>
    );
}

/** "Core Rulebook pg. 283; ...", and the entry on Archive of Nethys. */
export function SourceLine(props: {
    sources: { book: string; page: number | null }[];
    fallback: string;
    link: string | null;
}) {
    const books = () =>
        props.sources.map((source) => (source.page ? `${source.book} pg. ${source.page}` : source.book)).join("; ");
    return (
        <p class={entryStyles.source}>
            Source: {books() || props.fallback}
            <Show when={props.link}>
                {(link) => (
                    <>
                        {" · "}
                        <a href={link()} target="_blank" rel="noreferrer">
                            Archive of Nethys ↗
                        </a>
                    </>
                )}
            </Show>
        </p>
    );
}
