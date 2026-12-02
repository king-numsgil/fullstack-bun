import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert, button } from "@/styled-system/recipes";

/** A note that does not exist or that the caller may not read (the same, on purpose). The space stays. */
export default function NoteError(props: ErrorProps) {
    const missing = () =>
        props.error instanceof RpcError && (props.error.code === "NOT_FOUND" || props.error.code === "INVALID_INPUT");
    const a = alert({ tone: "danger" });
    return (
        <div id="note-error" role="alert" class={a.root}>
            <b class={a.title}>Can't show this note</b>
            <span>
                {missing() ? "There is no such note, or it is not shared with you." : "Could not load this note."}
            </span>
            <button type="button" class={button({ size: "sm" })} onClick={() => props.retry()}>
                Retry
            </button>
        </div>
    );
}
