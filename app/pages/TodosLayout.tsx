import { createSignal, For, type SourceAccessor } from "solid-js";
import { css } from "../../styled-system/css";
import { Outlet, type RouteProps } from "../../framework/router/router.tsx";
import type { Todo } from "../../server/api.ts";
import { Link } from "../routes.ts";
import { rpc } from "../rpc.ts";

const styles = {
    columns: css({ display: "flex", gap: "8" }),
    form: css({ display: "flex", gap: "2", marginBlock: "4" }),
    list: css({ listStyle: "disc", paddingInlineStart: "6" }),
    done: css({ textDecoration: "line-through" }),
};

/** Layout for /todos/*: the list stays mounted while the outlet switches between todos. */
export default function TodosLayout(props: RouteProps<"todos", SourceAccessor<Todo[]>>) {
    const [title, setTitle] = createSignal("");

    async function add(event: SubmitEvent) {
        event.preventDefault();
        const value = title().trim();
        if (value === "") {
            return;
        }
        await rpc.api.addTodo({ title: value });
        setTitle("");
    }

    return (
        <div class={styles.columns}>
            <section>
                <form class={styles.form} onSubmit={add}>
                    <input id="todo-title" value={title()} onInput={(event) => setTitle(event.currentTarget.value)} />
                    <button id="todo-add" type="submit">
                        Add
                    </button>
                </form>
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
            <aside id="todo-outlet">
                <Outlet fallback={<p>Loading todo…</p>} />
            </aside>
        </div>
    );
}
