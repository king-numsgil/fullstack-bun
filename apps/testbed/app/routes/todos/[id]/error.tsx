import type { ErrorProps } from "@numsgil/framework/router/router.tsx";
import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";

const styles = {
    box: css({ display: "grid", gap: "3", justifyItems: "start" }),
};

/** Error boundary of the todo detail route; the todos layout around it stays on screen. */
export default function TodoError(props: ErrorProps) {
    const message = () => {
        if (props.error instanceof RpcError) {
            return props.error.code === "NOT_FOUND"
                ? "This todo does not exist."
                : `Invalid todo (${props.error.code}).`;
        }
        return "Could not load this todo.";
    };
    const a = alert({ tone: "danger" });

    return (
        <div id="todo-error" role="alert" class={styles.box}>
            <p class={a.root}>
                <b class={a.title}>Can't show this todo</b>
                {message()}
            </p>
            <button id="todo-retry" type="button" class={button({ size: "sm" })} onClick={() => props.retry()}>
                Retry
            </button>
        </div>
    );
}
