import type { ErrorProps } from "@/framework/router/router.tsx";
import { RpcError } from "@/framework/rpc/errors.ts";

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
    return (
        <p id="users-error" role="alert">
            {message()}
        </p>
    );
}
