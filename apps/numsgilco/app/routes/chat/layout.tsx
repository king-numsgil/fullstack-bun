import { Loading, Show } from "solid-js";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    gate: css({ display: "grid", gap: "3", maxWidth: "prose" }),
    title: css({ margin: "0" }),
    hint: css({ color: "muted", margin: "0" }),
};

/** /chat/...: chats are each person's own, so a visitor is asked to log in. */
export default function ChatLayout() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={<p>Loading…</p>}>
            <Show
                when={me()}
                fallback={
                    <section class={styles.gate}>
                        <h2 class={styles.title}>Chat</h2>
                        <p class={styles.hint}>
                            <Link href="/login">Log in</Link> to chat with your own models.
                        </p>
                    </section>
                }
            >
                <Outlet />
            </Show>
        </Loading>
    );
}
