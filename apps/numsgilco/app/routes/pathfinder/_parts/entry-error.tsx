import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert, button } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";

/** A spell or feat that could not be shown, under its list. */
export function EntryError(
    props: ErrorProps & { id: string; noun: string; listPath: "/pathfinder/spells" | "/pathfinder/feats" },
) {
    const missing = () => props.error instanceof RpcError && props.error.code === "NOT_FOUND";
    const a = alert({ tone: "danger" });
    return (
        <div id={props.id} role="alert" class={a.root}>
            <b class={a.title}>Can't show this {props.noun}</b>
            <span>{missing() ? `There is no such ${props.noun}.` : `Could not load this ${props.noun}.`}</span>
            <span>
                <button type="button" class={button({ size: "sm" })} onClick={() => props.retry()}>
                    Retry
                </button>{" "}
                <Link href={props.listPath}>Back to the list</Link>
            </span>
        </div>
    );
}
