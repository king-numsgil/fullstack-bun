import type { ErrorProps } from "../../framework/router/router.tsx";
import { RpcError } from "../../framework/rpc/errors.ts";

/** Error boundary of the todo detail route; the todos layout around it stays on screen. */
export function TodoError(props: ErrorProps) {
    const message = () => {
        if (props.error instanceof RpcError) {
            return props.error.code === "NOT_FOUND"
                ? "This todo does not exist."
                : `Invalid todo (${props.error.code}).`;
        }
        return "Could not load this todo.";
    };

    return (
        <div id="todo-error" role="alert">
            <p>{message()}</p>
            <button id="todo-retry" onClick={() => props.retry()}>
                Retry
            </button>
        </div>
    );
}
