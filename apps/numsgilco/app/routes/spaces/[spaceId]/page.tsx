import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import { PencilIcon } from "@numsgil/design";
import { Outlet, type RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, button, dialog, field, navLink, panel, tag } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { formatDate } from "@/app/format.ts";
import { Link, location } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { SpaceBar } from "./_parts/space-bar.tsx";
import type { load } from "./route.ts";

type Props = RouteProps<"/spaces/:spaceId", ReturnType<typeof load>>;

const styles = {
    page: css({ display: "grid", gap: "6" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "4", rowGap: "2" }),
    title: css({ display: "flex", alignItems: "center", gap: "1", minWidth: "0" }),
    name: css({ margin: "0", fontSize: "3xl", overflowWrap: "anywhere" }),
    links: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    newNote: css({ marginInlineStart: "auto" }),
    recent: css({ display: "grid", gap: "1.5", "& a": { textDecoration: "none" } }),
    date: css({ fontSize: "sm", color: "muted", marginInlineStart: "2" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

/** The owner's pencil next to the name, and the dialog it opens. */
function Rename(props: { spaceId: string; name: string }) {
    const d = dialog();
    const f = field();
    const [name, setName] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    let box: HTMLDialogElement | undefined;

    async function save(event: SubmitEvent) {
        event.preventDefault();
        setError(null);
        try {
            await rpc.api.spaces.rename({ spaceId: props.spaceId, name: name() });
            box?.close();
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    return (
        <>
            <button
                id="space-rename"
                type="button"
                class={button({ tone: "ghost", size: "sm" })}
                aria-label="Rename this space"
                title="Rename"
                onClick={() => {
                    // Start from the current name, selected, ready to be typed over.
                    setName(props.name);
                    setError(null);
                    box?.showModal();
                    box?.querySelector("input")?.select();
                }}
            >
                <PencilIcon />
            </button>
            <dialog
                ref={(element) => (box = element)}
                id="space-rename-dialog"
                class={d.root}
                closedby="any"
                aria-labelledby="space-rename-title"
            >
                <form class={d.content} onSubmit={save}>
                    <h2 id="space-rename-title" class={d.title}>
                        Rename the space
                    </h2>
                    <div class={f.root}>
                        <label class={f.label} for="space-rename-input">
                            Name
                        </label>
                        <input
                            id="space-rename-input"
                            required
                            value={name()}
                            onInput={(event) => setName(event.currentTarget.value)}
                        />
                    </div>
                    <Show when={error()}>
                        <p class={alert().root} role="alert">
                            {error()}
                        </p>
                    </Show>
                    <div class={d.actions}>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => box?.close()}>
                            Cancel
                        </button>
                        <button id="space-rename-save" type="submit" class={button({ tone: "primary" })}>
                            Rename
                        </button>
                    </div>
                </form>
            </dialog>
        </>
    );
}

/** The space's front page: its name and settings over what changed lately. */
function SpaceHome(props: { data: Props["data"]; spaceId: string }) {
    const space = () => props.data.space();
    const editor = () => space().role !== "reader";
    const recent = () =>
        [...props.data.tree()].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 10);

    return (
        <>
            <header class={styles.head}>
                <div class={styles.title}>
                    <h2 id="space-name" class={styles.name}>
                        {space().name}
                    </h2>
                    {/* Outside the heading: its dialog is not part of the title. */}
                    <Show when={space().role === "owner"}>
                        <Rename spaceId={props.spaceId} name={space().name} />
                    </Show>
                </div>
                <div class={styles.links}>
                    <span id="space-role" class={space().role === "reader" ? tag({ tone: "muted" }) : tag()}>
                        {space().role}
                    </span>
                    <Show when={editor()}>
                        <Link href={`/spaces/${props.spaceId}/members`} class={navLink()}>
                            Members
                        </Link>
                    </Show>
                </div>
                <Show when={editor()}>
                    <Link
                        href={`/spaces/${props.spaceId}/new`}
                        class={`${button({ tone: "primary", size: "sm" })} ${styles.newNote}`}
                    >
                        New note
                    </Link>
                </Show>
            </header>
            <section id="space-home" class={panel()}>
                <h3>Recently changed</h3>
                <Show
                    when={recent().length > 0}
                    fallback={
                        <p id="space-empty" class={styles.hint}>
                            No notes here yet.
                        </p>
                    }
                >
                    <ul class={styles.recent}>
                        <For each={recent()}>
                            {(note) => (
                                <li>
                                    <Link href={`/spaces/${props.spaceId}/notes/${note.id}`}>{note.title}</Link>
                                    <span class={styles.date}>{formatDate(note.updatedAt)}</span>
                                </li>
                            )}
                        </For>
                    </ul>
                </Show>
            </section>
        </>
    );
}

/**
 * /spaces/:spaceId: a frame for the space's pages. Its front page has the big name and the
 * settings; a note, the editor and the members open under a breadcrumb bar instead. The
 * notes themselves are in the app's sidebar.
 */
export default function SpacePage(props: Props) {
    const space = () => props.data.space();
    const onFrontPage = () => location().pathname.replace(/\/$/, "") === `/spaces/${props.params.spaceId}`;

    return (
        <div class={styles.page}>
            <Title>{space().name} · numsgil.co</Title>
            <Show when={!onFrontPage()}>
                <SpaceBar
                    spaceId={props.params.spaceId}
                    name={space().name}
                    tree={props.data.tree()}
                    canEdit={space().role !== "reader"}
                />
            </Show>
            <Outlet fallback={<p>Loading…</p>} empty={<SpaceHome data={props.data} spaceId={props.params.spaceId} />} />
        </div>
    );
}
