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
    page: css({ display: "grid", gap: "6" }),
    heading: css({ margin: "0" }),
    intro: css({ textStyle: "prose", margin: "0" }),
    // As many columns as fit: a few spaces fill a row instead of a corner.
    grid: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, var(--sizes-rail)), 1fr))",
    }),
    // The whole card is the link; its frame lights up like a button's.
    card: css({
        minHeight: "24",
        alignContent: "space-between",
        color: "fg",
        textDecoration: "none",
        transitionProperty: "border-color, background",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _hover: { color: "fg", borderColor: "accent", background: "raised" },
    }),
    name: css({ textStyle: "title", fontSize: "xl", overflowWrap: "anywhere" }),
    start: css({ alignContent: "space-between", minHeight: "24" }),
    form: css({ display: "flex", gap: "2" }),
};

/** The caller's spaces as cards, and a card to start one. */
function Spaces() {
    const list = createLiveQuery(rpc, "spaces.list");
    const [name, setName] = createSignal("");
    const [starter, setStarter] = createSignal(true);
    const [error, setError] = createSignal<string | null>(null);

    async function create(event: SubmitEvent) {
        event.preventDefault();
        setError(null);
        try {
            const space = await rpc.api.spaces.create({ name: name(), starter: starter() });
            setName("");
            navigate(`/spaces/${space.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    return (
        <section class={styles.page}>
            <h2 class={styles.heading}>Your spaces</h2>
            <Show when={list().length === 0}>
                <p id="no-spaces" class={styles.intro}>
                    No spaces yet: start one below.
                </p>
            </Show>
            <ul id="spaces" class={styles.grid}>
                <For each={list()}>
                    {(space) => (
                        <li>
                            <Link href={`/spaces/${space.id}`} class={`${panel({ marker: "none" })} ${styles.card}`}>
                                <span class={styles.name}>{space.name}</span>
                                <span>
                                    <span class={tag({ tone: space.role === "owner" ? "accent" : "muted" })}>
                                        {space.role}
                                    </span>
                                </span>
                            </Link>
                        </li>
                    )}
                </For>
                <li>
                    <form class={`${panel()} ${styles.start}`} onSubmit={create}>
                        <h3>Start a space</h3>
                        <div class={styles.form}>
                            <input
                                id="space-new"
                                aria-label="New space"
                                placeholder="A world, a design document…"
                                value={name()}
                                onInput={(event) => setName(event.currentTarget.value)}
                            />
                            <button id="space-create" type="submit" class={button({ tone: "primary" })}>
                                Start
                            </button>
                        </div>
                        <label>
                            <input
                                id="space-starter"
                                type="checkbox"
                                checked={starter()}
                                onChange={(event) => setStarter(event.currentTarget.checked)}
                            />{" "}
                            Start with the guide
                        </label>
                        <Show when={error()}>
                            <p class={alert().root} role="alert">
                                {error()}
                            </p>
                        </Show>
                    </form>
                </li>
            </ul>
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
