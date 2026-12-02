import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert, button } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";

/** A space that does not exist, or that the caller is not a member of (the same, on purpose). */
export default function SpaceError(props: ErrorProps) {
    const message = () => {
        if (props.error instanceof RpcError) {
            if (props.error.code === "UNAUTHORIZED") return "Log in to open this space.";
            if (props.error.code === "NOT_FOUND" || props.error.code === "INVALID_INPUT")
                return "There is no such space, or it is not shared with you.";
        }
        return "Could not load this space.";
    };
    const a = alert({ tone: "danger" });
    return (
        <div id="space-error" role="alert" class={a.root}>
            <b class={a.title}>Can't open this space</b>
            <span>{message()}</span>
            <span>
                <Link href="/">Your spaces</Link> ·{" "}
                <button type="button" class={button({ size: "sm" })} onClick={() => props.retry()}>
                    Retry
                </button>
            </span>
        </div>
    );
}
