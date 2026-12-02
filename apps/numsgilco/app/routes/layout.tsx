import { Title } from "@solidjs/meta";
import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { AppShell, Logo, SidebarSection, ThemeToggle } from "@numsgil/design";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, sidebarLink } from "@/styled-system/recipes";
import { auth } from "@/app/auth.ts";
import { Link, location, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { SpaceNotes } from "./_parts/space-notes.tsx";

const styles = {
    wordmark: css({
        display: "inline-flex",
        alignItems: "center",
        gap: "2",
        fontFamily: "serif",
        fontSize: "xl",
        fontWeight: "semibold",
        color: "fg",
        textDecoration: "none",
        whiteSpace: "nowrap",
    }),
    whoami: css({ textStyle: "mono", fontSize: "sm", color: "muted", hideBelow: "sm" }),
    nav: css({ paddingInline: "2" }),
};

/** Who is logged in, with a logout button; or a link to log in. */
function Account() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={null}>
            <Show
                when={me()}
                fallback={
                    <Link href="/login" class={button({ tone: "ghost", size: "sm" })}>
                        Log in
                    </Link>
                }
            >
                <span id="whoami" class={styles.whoami}>
                    {me()?.username}
                </span>
                <button
                    id="logout"
                    type="button"
                    class={button({ tone: "ghost", size: "sm" })}
                    onClick={async () => {
                        await auth.logout();
                        navigate("/");
                    }}
                >
                    Log out
                </button>
            </Show>
        </Loading>
    );
}

/** The caller's spaces; the open one is marked even while one of its notes is. */
function SpaceLinks() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={null}>
            <Show when={me()}>
                <SpaceList />
            </Show>
        </Loading>
    );
}

function SpaceList() {
    const spaces = createLiveQuery(rpc, "spaces.list");
    const inside = (id: string) => location().pathname.startsWith(`/spaces/${id}/`);
    /** The space the page is in, if it is one of the caller's. */
    const openSpace = createMemo(() => {
        const id = /^\/spaces\/([0-9A-Z]{26})(\/|$)/.exec(location().pathname)?.[1];
        return spaces().find((space) => space.id === id) ?? null;
    });
    return (
        <Show when={spaces().length > 0}>
            <SidebarSection title="Your spaces">
                <For each={spaces()}>
                    {(space) => (
                        // Literal variants: Panda only generates the CSS of variants it can read.
                        <Link
                            href={`/spaces/${space.id}`}
                            class={inside(space.id) ? sidebarLink({ active: true }) : sidebarLink()}
                        >
                            {space.name}
                        </Link>
                    )}
                </For>
            </SidebarSection>
            <Show when={openSpace()}>
                {(space) => (
                    <SidebarSection title={space().name}>
                        {/* A space just left, or a hiccup: the sidebar stays, the page reports it. */}
                        <Errored fallback={null}>
                            <Loading fallback={null}>
                                <SpaceNotes spaceId={space().id} />
                            </Loading>
                        </Errored>
                    </SidebarSection>
                )}
            </Show>
        </Show>
    );
}

/** Root layout: the app shell (bar, sidebar) around every page. */
export default function RootLayout() {
    return (
        <>
            {/* The default; a page's own <Title> wins while it is on screen. */}
            <Title>numsgil.co</Title>
            <AppShell
                brand={
                    <Link href="/" class={styles.wordmark}>
                        <Logo height={26} />
                        numsgil.co
                    </Link>
                }
                actions={
                    <>
                        <Account />
                        <ThemeToggle />
                    </>
                }
                sidebar={
                    <nav class={styles.nav} aria-label="Main">
                        <SidebarSection>
                            <Link href="/" class={sidebarLink()}>
                                Spaces
                            </Link>
                        </SidebarSection>
                        <SpaceLinks />
                    </nav>
                }
            >
                <Outlet fallback={<p>Loading…</p>} />
            </AppShell>
        </>
    );
}
