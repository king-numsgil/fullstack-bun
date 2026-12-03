import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, bareButton, button, panel } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { formatDateTime } from "@/app/format.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { railStyles } from "../../_parts/rail-styles.ts";
import { VersionDetail } from "../../_parts/version-detail.tsx";
import type { load } from "./route.ts";

const REASONS = {
    create: "Created",
    save: "Saved",
    rename: "Links renamed",
    restore: "Restored an older version",
    untrash: "Back from the trash",
} as const;

const styles = {
    page: css({ display: "grid", gap: "6" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0", fontSize: "3xl", overflowWrap: "anywhere" }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    main: css({ display: "grid", gap: "4", minWidth: "0" }),
    selected: css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
    }),
    meta: css({ margin: "0", color: "muted" }),
    list: css({ display: "grid", padding: "2", gap: "0.5" }),
    version: css({
        display: "grid",
        gap: "0.5",
        textAlign: "start",
        justifyContent: "start",
        justifyItems: "start",
        paddingInline: "3",
        paddingBlock: "2",
        _hover: { background: "accent.soft" },
        "&[aria-current=true]": { boxShadow: "marker", background: "accent.soft" },
    }),
    versionTitle: css({ fontWeight: "bold" }),
    versionMeta: css({ color: "muted", fontSize: "sm" }),
};

/**
 * /spaces/:spaceId/history/:noteId: a note's versions (owner and editors). The rail lists
 * them, newest first; the page shows the chosen one, and can bring it back or forget the
 * older ones.
 */
export default function HistoryPage(props: RouteProps<"/spaces/:spaceId/history/:noteId", ReturnType<typeof load>>) {
    const data = () => props.data();
    const [chosen, setChosen] = createSignal<number | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const shown = () => chosen() ?? data().current;
    const entry = () => data().versions.find((v) => v.version === shown());
    /** The version kept just before the shown one, if any (compacting leaves gaps). */
    const previous = () => data().versions.find((v) => v.version < shown())?.version ?? null;
    const noteHref = () => `/spaces/${props.params.spaceId}/notes/${props.params.noteId}` as const;

    async function restore(version: number) {
        setBusy(true);
        setError(null);
        try {
            await rpc.api.notes.history.restore({ noteId: props.params.noteId, version });
            setChosen(null);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    async function compact(older: number) {
        if (!confirm(`Forget the ${older} older version${older === 1 ? "" : "s"}? Only the current one stays.`)) return;
        setBusy(true);
        setError(null);
        try {
            await rpc.api.notes.history.compact({ noteId: props.params.noteId });
            setChosen(null);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <div id="note-history" class={styles.page}>
            <Title>History of {data().versions[0]?.title ?? "a note"} · numsgil.co</Title>
            <header class={styles.head}>
                <h2 class={styles.title}>History of {data().versions[0]?.title}</h2>
                <div class={styles.actions}>
                    <Link href={noteHref()} class={button({ size: "sm" })}>
                        Back to the note
                    </Link>
                    <Show when={data().versions.length > 1}>
                        <button
                            id="history-compact"
                            type="button"
                            class={button({ tone: "danger", size: "sm" })}
                            disabled={busy()}
                            // The count comes from the button: a live query read in a handler throws while it refetches.
                            data-older={data().versions.length - 1}
                            onClick={(event) => void compact(Number(event.currentTarget.dataset.older))}
                        >
                            Compact history
                        </button>
                    </Show>
                </div>
            </header>
            <Show when={error()}>
                <p class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
            <div class={railStyles.columns}>
                <div class={styles.main}>
                    <Show when={entry()}>
                        {(version) => (
                            <div class={styles.selected}>
                                <p class={styles.meta}>
                                    Version {version().version} · {REASONS[version().reason]} ·{" "}
                                    {formatDateTime(new Date(version().savedAt))}
                                    {version().savedBy ? ` by ${version().savedBy}` : ""}
                                </p>
                                <Show
                                    when={version().version !== data().current}
                                    fallback={<span class={styles.meta}>This is the note as it is now.</span>}
                                >
                                    <button
                                        id="history-restore"
                                        type="button"
                                        class={button({ tone: "primary", size: "sm" })}
                                        disabled={busy()}
                                        data-version={version().version}
                                        onClick={(event) => void restore(Number(event.currentTarget.dataset.version))}
                                    >
                                        Restore this version
                                    </button>
                                </Show>
                            </div>
                        )}
                    </Show>
                    <VersionDetail
                        noteId={props.params.noteId}
                        version={shown()}
                        previous={previous()}
                        current={data().current}
                    />
                </div>
                <aside class={`${panel()} ${railStyles.rail} ${railStyles.railTop}`} aria-label="Versions">
                    <nav id="history-versions" class={styles.list}>
                        <For each={data().versions}>
                            {(version) => (
                                <button
                                    type="button"
                                    class={`${bareButton()} ${styles.version}`}
                                    aria-current={version.version === shown() ? "true" : "false"}
                                    data-version={version.version}
                                    onClick={() => setChosen(version.version)}
                                >
                                    <span class={styles.versionTitle}>
                                        {version.version === data().current ? "Now" : `Version ${version.version}`}
                                        {" · "}
                                        {REASONS[version.reason]}
                                    </span>
                                    <span class={styles.versionMeta}>
                                        {formatDateTime(new Date(version.savedAt))}
                                        {version.savedBy ? ` · ${version.savedBy}` : ""}
                                    </span>
                                </button>
                            )}
                        </For>
                    </nav>
                </aside>
            </div>
        </div>
    );
}
