import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { middleware, type AuthedContext } from "@/server/procedures.ts";

/**
 * Every procedure below needs a logged-in user: calls without one are refused with
 * UNAUTHORIZED, and the procedures (made with `authed`) see `ctx.user` as never null.
 */
export default middleware<AuthedContext>(async ({ ctx, next }) => {
    if (!ctx.user) {
        throw new RpcError("UNAUTHORIZED", "Log in first");
    }
    return next({ ...ctx, user: ctx.user });
});
