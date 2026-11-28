import type { SourceAccessor } from "solid-js";
import type { RouteProps } from "../../framework/router/router.tsx";
import type { Todo } from "../../server/api.ts";
import { Link } from "../routes.ts";
import { rpc } from "../rpc.ts";

/** `props.data` is the live `getTodo` query the route's loader started; failures go to TodoError. */
export default function TodoPage(props: RouteProps<":id", SourceAccessor<Todo>>) {
    return (
        <article>
            <h2 id="todo-detail-title">{props.data().title}</h2>
            <button id="todo-toggle" onClick={() => rpc.api.toggleTodo({ id: props.data().id })}>
                {props.data().done ? "Mark as not done" : "Mark as done"}
            </button>
            <p>
                <Link href="/todos">Close</Link>
            </p>
        </article>
    );
}
