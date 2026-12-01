import type { ErrorProps } from "@numsgil/framework/router/router.tsx";
import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { alert } from "@/styled-system/recipes";

/** Shown when users.list refuses: not logged in, or not an admin. */
export default function UsersError(props: ErrorProps) {
    const message = () => {
        if (props.error instanceof RpcError && props.error.code === "UNAUTHORIZED") {
            return "Log in as an admin to manage users.";
        }
        if (props.error instanceof RpcError && props.error.code === "FORBIDDEN") {
            return "Only admins can manage users.";
        }
        return "Could not load the users.";
    };
    const a = alert({ tone: "danger" });
    return (
        <div class={a.root} role="alert">
            <b class={a.title}>No access</b>
            <span id="users-error">{message()}</span>
        </div>
    );
}
