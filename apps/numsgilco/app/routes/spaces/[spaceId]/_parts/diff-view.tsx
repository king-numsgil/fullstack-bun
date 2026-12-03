import { createMemo, For, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { diffLines, diffSize, type DiffLine } from "@/app/markdown/diff.ts";

/** Unchanged lines kept around each change; longer unchanged runs fold into one line. */
const CONTEXT = 3;

const styles = {
    root: css({
        textStyle: "mono",
        fontSize: "sm",
        lineHeight: "relaxed",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        overflowX: "auto",
    }),
    line: css({
        display: "block",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        paddingInline: "3",
        minHeight: "[1lh]",
    }),
    added: css({ background: "accent.soft", "&::before": { content: '"+ "', color: "accent" } }),
    removed: css({ background: "danger.soft", "&::before": { content: '"− "', color: "danger" } }),
    same: css({ color: "muted", "&::before": { content: '"  "' } }),
    folded: css({ color: "muted", fontStyle: "italic", paddingInline: "3", paddingBlock: "1" }),
    summary: css({ color: "muted", fontSize: "sm", margin: "0" }),
    none: css({ color: "muted", margin: "0", padding: "3" }),
};

type Row = DiffLine | { kind: "folded"; count: number };

/** Long unchanged runs, folded to a count: only what changed, and a little around it. */
function fold(lines: DiffLine[]): Row[] {
    const rows: Row[] = [];
    let i = 0;
    while (i < lines.length) {
        if (lines[i]!.kind !== "same") {
            rows.push(lines[i++]!);
            continue;
        }
        let end = i;
        while (end < lines.length && lines[end]!.kind === "same") end++;
        const keepBefore = i === 0 ? 0 : CONTEXT;
        const keepAfter = end === lines.length ? 0 : CONTEXT;
        if (end - i > keepBefore + keepAfter + 1) {
            rows.push(...lines.slice(i, i + keepBefore));
            rows.push({ kind: "folded", count: end - i - keepBefore - keepAfter });
            rows.push(...lines.slice(end - keepAfter, end));
        } else {
            rows.push(...lines.slice(i, end));
        }
        i = end;
    }
    return rows;
}

/** How `before` became `after`: added lines in green, removed in red, the rest folded. */
export function DiffView(props: { before: string; after: string; id?: string }) {
    const lines = createMemo(() => diffLines(props.before, props.after));
    const size = () => diffSize(lines());
    return (
        <div id={props.id}>
            <p class={styles.summary}>
                {size().added} line{size().added === 1 ? "" : "s"} added, {size().removed} removed
            </p>
            <div class={styles.root}>
                <Show
                    when={size().added + size().removed > 0}
                    fallback={<p class={styles.none}>The text is the same.</p>}
                >
                    <For each={fold(lines())}>
                        {(row) =>
                            row.kind === "folded" ? (
                                <div class={styles.folded}>
                                    ⋯ {row.count} unchanged line{row.count === 1 ? "" : "s"}
                                </div>
                            ) : (
                                <span
                                    class={`${styles.line} ${row.kind === "added" ? styles.added : row.kind === "removed" ? styles.removed : styles.same}`}
                                    data-kind={row.kind}
                                >
                                    {row.text}
                                </span>
                            )
                        }
                    </For>
                </Show>
            </div>
        </div>
    );
}
