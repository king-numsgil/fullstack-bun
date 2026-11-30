import { Title } from "@solidjs/meta";
import { Loading, Show } from "solid-js";
import { Outlet } from "@/framework/router/router.tsx";
import { createLiveQuery } from "@/framework/rpc/solid.ts";
import { css } from "@/styled-system/css";
import { auth } from "@/app/auth.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    page: css({
        fontFamily: "sans",
        padding: "8",
    }),
    title: css({
        color: "title",
    }),
    nav: css({
        display: "flex",
        gap: "4",
        marginBlock: "4",
        "& a[aria-current=page]": { fontWeight: "bold" },
    }),
};

/**
 * Who is logged in, with a logout button; or a link to log in. Admins also get "Manage
 * users": hiding it from others is only for comfort, the server refuses them anyway.
 */
function Account() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={null}>
            <Show when={me()} fallback={<Link href="/login">Log in</Link>}>
                <Show when={me()?.role === "admin"}>
                    <Link href="/users">Manage users</Link>
                </Show>
                <span id="whoami">{me()?.username}</span>
                <button id="logout" type="button" onClick={() => void auth.logout()}>
                    Log out
                </button>
            </Show>
        </Loading>
    );
}

/** Root layout (on every page, so it is bundled with the app rather than lazy-loaded). */
export default function RootLayout() {
    return (
        <main class={styles.page}>
            {/* The default; a page's own <Title> wins while it is on screen. */}
            <Title>fullstack-bun</Title>
            <h1 class={styles.title}>fullstack-bun</h1>
            <nav class={styles.nav}>
                <Link href="/">Home</Link>
                <Link href="/todos">Todos</Link>
                <Account />
            </nav>
            <Outlet fallback={<p>Loading…</p>} />
        </main>
    );
}
