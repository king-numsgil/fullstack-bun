import { Title } from "@solidjs/meta";
import { Loading, Show } from "solid-js";
import { Crown } from "@numsgil/framework/design/crown.tsx";
import { Outlet } from "@numsgil/framework/router/router.tsx";
import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { css } from "@/styled-system/css";
import { button, navLink } from "@/styled-system/recipes";
import { auth } from "@/app/auth.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { ThemeToggle } from "@/app/theme-toggle.tsx";

const styles = {
    bar: css({
        position: "sticky",
        top: "0",
        zIndex: "sticky",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: "6",
        rowGap: "2",
        paddingBlock: "2",
        paddingInline: "4",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    wordmark: css({
        display: "inline-flex",
        alignItems: "center",
        gap: "2",
        margin: "0",
        fontSize: "xl",
        "& a": { color: "fg", textDecoration: "none" },
        "& svg": { color: "gold" },
    }),
    nav: css({ display: "flex", flexWrap: "wrap", gap: "0.5" }),
    account: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2", marginInlineStart: "auto" }),
    whoami: css({ textStyle: "mono", fontSize: "sm", color: "muted" }),
    page: css({ maxWidth: "page", marginInline: "auto", padding: "4", md: { padding: "6" } }),
};

/**
 * Who is logged in, with a logout button; or a link to log in. Admins also get "Manage
 * users": hiding it from others is only for comfort, the server refuses them anyway.
 */
function Account() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={null}>
            <Show
                when={me()}
                fallback={
                    <Link href="/login" class={navLink()}>
                        Log in
                    </Link>
                }
            >
                <Show when={me()?.role === "admin"}>
                    <Link href="/users" class={navLink()}>
                        Manage users
                    </Link>
                </Show>
                <span id="whoami" class={styles.whoami}>
                    {me()?.username}
                </span>
                <button
                    id="logout"
                    type="button"
                    class={button({ tone: "ghost", size: "sm" })}
                    onClick={() => void auth.logout()}
                >
                    Log out
                </button>
            </Show>
        </Loading>
    );
}

/** Root layout (on every page, so it is bundled with the app rather than lazy-loaded). */
export default function RootLayout() {
    return (
        <>
            {/* The default; a page's own <Title> wins while it is on screen. */}
            <Title>fullstack-bun</Title>
            <header class={styles.bar}>
                <h1 class={styles.wordmark}>
                    <Crown />
                    <Link href="/">fullstack-bun</Link>
                </h1>
                <nav class={styles.nav} aria-label="Main">
                    <Link href="/" class={navLink()}>
                        Home
                    </Link>
                    <Link href="/todos" class={navLink()}>
                        Todos
                    </Link>
                    <Link href="/styleguide" class={navLink()}>
                        Style guide
                    </Link>
                </nav>
                <nav class={styles.account} aria-label="Account">
                    <Account />
                    <ThemeToggle />
                </nav>
            </header>
            <main class={styles.page}>
                <Outlet fallback={<p>Loading…</p>} />
            </main>
        </>
    );
}
