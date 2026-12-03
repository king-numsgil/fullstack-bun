import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert, button } from "@/styled-system/recipes";

/** The trash is for the space's owner and editors; readers are told so. */
export default function TrashError(props: ErrorProps) {
    const refused = () => props.error instanceof RpcError && props.error.code === "FORBIDDEN";
    const a = alert({ tone: "danger" });
    return (
        <div id="trash-error" role="alert" class={a.root}>
            <b class={a.title}>Can't show the trash</b>
            <span>
                {refused() ? "Only the space's owner and editors can see its trash." : "Could not load the trash."}
            </span>
            <button type="button" class={button({ size: "sm" })} onClick={() => props.retry()}>
                Retry
            </button>
        </div>
    );
}
