import { Title } from "@solidjs/meta";
import type { RouteProps } from "@/framework/router/router.tsx";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import type { load } from "./route.ts";

/** "/todos/:id": `props.data` is the live query route.ts started; failures go to error.tsx. */
export default function TodoPage(props: RouteProps<"/todos/:id", ReturnType<typeof load>>) {
    return (
        <article>
            <Title>{props.data().title} · Todos</Title>
            <h2 id="todo-detail-title">{props.data().title}</h2>
            <button id="todo-toggle" onClick={() => rpc.api.todos.toggle({ id: props.data().id })}>
                {props.data().done ? "Mark as not done" : "Mark as done"}
            </button>
            <p>
                <Link href="/todos">Close</Link>
            </p>
        </article>
    );
}
