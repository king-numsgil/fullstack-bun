import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert, button } from "@/styled-system/recipes";
import { Link, type navigate } from "@/app/router.ts";

/** A spell, feat or character that could not be shown, under its list (`listPath`). */
export function EntryError(props: ErrorProps & { id: string; noun: string; listPath: string; listName?: string }) {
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
                <Link href={props.listPath as Parameters<typeof navigate>[0]}>
                    Back to {props.listName ?? "the list"}
                </Link>
            </span>
        </div>
    );
}
