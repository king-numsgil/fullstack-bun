import { Title } from "@solidjs/meta";
import { createSignal, For, Loading, Show } from "solid-js";
import { Outlet, type RouteProps } from "@numsgil/framework/router/router.tsx";
import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { css } from "@/styled-system/css";
import { button, panel } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import type { load } from "./route.ts";

const styles = {
    columns: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "minmax(0, 1fr)",
        md: { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" },
    }),
    form: css({ display: "flex", gap: "2" }),
    list: css({
        display: "grid",
        "& li": {
            paddingBlock: "2",
            borderBottomWidth: "thin",
            borderBottomStyle: "solid",
            borderBottomColor: "line",
        },
        "& li:last-child": { borderBottomWidth: "none" },
        "& a": { textDecoration: "none" },
    }),
    done: css({ textDecoration: "line-through", color: "muted" }),
};

/**
 * /todos, and the page around /todos/:id: the list stays mounted while its outlet
 * switches between todos (and shows a hint when none is open).
 */
export default function TodosPage(props: RouteProps<"/todos", ReturnType<typeof load>>) {
    const [title, setTitle] = createSignal("");
    // Adding todos needs a login (the procedure sits below api/(authed)/).
    const me = createLiveQuery(rpc, "auth.me");

    async function add(event: SubmitEvent) {
        event.preventDefault();
        const value = title().trim();
        if (value === "") {
            return;
        }
        await rpc.api.todos.add({ title: value });
        setTitle("");
    }

    return (
        <div class={styles.columns}>
            <Title>Todos</Title>
            <section class={panel()}>
                <h3>Todos</h3>
                <Loading fallback={null}>
                    <Show
                        when={me()}
                        fallback={
                            <p id="todos-login-hint">
                                <Link href="/login">Log in</Link> to see and add your todos.
                            </p>
                        }
                    >
                        <form class={styles.form} onSubmit={add}>
                            <input
                                id="todo-title"
                                aria-label="New todo"
                                placeholder="What needs doing?"
                                value={title()}
                                onInput={(event) => setTitle(event.currentTarget.value)}
                            />
                            <button id="todo-add" type="submit" class={button({ tone: "primary" })}>
                                Add
                            </button>
                        </form>
                    </Show>
                </Loading>
                <ul id="todos" class={styles.list}>
                    <For each={props.data()}>
                        {(todo) => (
                            // toISOString() only exists if createdAt arrived as a real Date.
                            <li
                                data-created-at={todo.createdAt.toISOString()}
                                class={todo.done ? styles.done : undefined}
                            >
                                <Link href={`/todos/${todo.id}`}>{todo.title}</Link>
                            </li>
                        )}
                    </For>
                </ul>
            </section>
            <aside id="todo-outlet" class={panel({ marker: "top" })}>
                <Outlet fallback={<p>Loading todo…</p>} empty={<p id="todos-index">Pick a todo to see it here.</p>} />
            </aside>
        </div>
    );
}
