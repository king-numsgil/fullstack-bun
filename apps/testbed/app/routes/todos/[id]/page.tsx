import { Title } from "@solidjs/meta";
import { Loading, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router/router.tsx";
import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { css } from "@/styled-system/css";
import { button, tag } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import type { load } from "./route.ts";

const styles = {
    article: css({ display: "grid", gap: "3", justifyItems: "start" }),
    title: css({ margin: "0" }),
};

/** "/todos/:id": `props.data` is the live query route.ts started; failures go to error.tsx. */
export default function TodoPage(props: RouteProps<"/todos/:id", ReturnType<typeof load>>) {
    // Toggling needs a login (the procedure sits below api/(authed)/).
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <article class={styles.article}>
            <Title>{props.data().title} · Todos</Title>
            <h2 id="todo-detail-title" class={styles.title}>
                {props.data().title}
            </h2>
            <Loading fallback={null}>
                <Show
                    when={me()}
                    fallback={
                        <p id="todo-status" class={tag({ tone: props.data().done ? "accent" : "muted" })}>
                            {props.data().done ? "Done" : "Not done"}
                        </p>
                    }
                >
                    <button
                        id="todo-toggle"
                        type="button"
                        class={button()}
                        onClick={() => rpc.api.todos.toggle({ id: props.data().id })}
                    >
                        {props.data().done ? "Mark as not done" : "Mark as done"}
                    </button>
                </Show>
            </Loading>
            <Link href="/todos">Close</Link>
        </article>
    );
}
