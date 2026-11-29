import { Title } from "@solidjs/meta";
import { Outlet } from "@/framework/router/router.tsx";
import { css } from "@/styled-system/css";
import { Link } from "@/app/router.ts";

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
            </nav>
            <Outlet fallback={<p>Loading…</p>} />
        </main>
    );
}
