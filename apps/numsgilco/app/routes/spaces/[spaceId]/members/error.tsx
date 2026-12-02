import { RpcError } from "@numsgil/framework/errors";
import type { ErrorProps } from "@numsgil/framework/router";
import { alert } from "@/styled-system/recipes";

/** Readers cannot see the member list (FORBIDDEN); the space stays on screen. */
export default function MembersError(props: ErrorProps) {
    const forbidden = () => props.error instanceof RpcError && props.error.code === "FORBIDDEN";
    const a = alert({ tone: "warning" });
    return (
        <div id="members-error" role="alert" class={a.root}>
            <b class={a.title}>Members</b>
            <span>
                {forbidden() ? "Only the space's owner and editors see who is in it." : "Could not load the members."}
            </span>
        </div>
    );
}
