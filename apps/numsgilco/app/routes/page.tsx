import { Title } from "@solidjs/meta";
import { createSignal, For, Loading, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, panel, tag } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    box: css({ maxWidth: "prose", display: "grid", gap: "4" }),
    intro: css({ textStyle: "prose", margin: "0" }),
    list: css({
        display: "grid",
        "& li": {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            paddingBlock: "2",
            borderBottomWidth: "thin",
            borderBottomStyle: "solid",
            borderBottomColor: "line",
        },
        "& li:last-child": { borderBottomWidth: "none" },
        "& a": { fontSize: "lg", textDecoration: "none" },
    }),
    form: css({ display: "flex", gap: "2" }),
};

/** The caller's spaces, and a form to start one. */
function Spaces() {
    const list = createLiveQuery(rpc, "spaces.list");
    const [name, setName] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);

    async function create(event: SubmitEvent) {
        event.preventDefault();
        setError(null);
        try {
            const space = await rpc.api.spaces.create({ name: name() });
            setName("");
            navigate(`/spaces/${space.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    return (
        <section class={`${panel()} ${styles.box}`}>
            <h3>Your spaces</h3>
            <Show when={list().length > 0} fallback={<p id="no-spaces">No spaces yet: start one below.</p>}>
                <ul id="spaces" class={styles.list}>
                    <For each={list()}>
                        {(space) => (
                            <li>
                                <Link href={`/spaces/${space.id}`}>{space.name}</Link>
                                <span class={tag({ tone: space.role === "owner" ? "accent" : "muted" })}>
                                    {space.role}
                                </span>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
            <form class={styles.form} onSubmit={create}>
                <input
                    id="space-new"
                    aria-label="New space"
                    placeholder="A world, a design document, a research topic…"
                    value={name()}
                    onInput={(event) => setName(event.currentTarget.value)}
                />
                <button id="space-create" type="submit" class={button({ tone: "primary" })}>
                    Start
                </button>
            </form>
            <Show when={error()}>
                <p class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
        </section>
    );
}

/** /: your spaces once logged in. */
export default function HomePage() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <>
            <Title>Spaces · numsgil.co</Title>
            <Loading fallback={<p>Loading…</p>}>
                <Show
                    when={me()}
                    fallback={
                        <section class={styles.box}>
                            <h2>Notes, worlds, research</h2>
                            <p class={styles.intro}>
                                Spaces of Markdown notes that link to each other, with math, shared with whoever you
                                choose. <Link href="/login">Log in</Link> to open yours.
                            </p>
                        </section>
                    }
                >
                    <Spaces />
                </Show>
            </Loading>
        </>
    );
}
