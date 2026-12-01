import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { authed, type AdminContext } from "@/server/procedures.ts";

/**
 * Every procedure below is for admins. It runs after (authed)'s middleware, so there is
 * always a user here: one who is not an admin gets FORBIDDEN, and the procedures (made
 * with `admin`) see `ctx.user.role` as "admin".
 */
export default authed.middleware<AdminContext>(async ({ ctx, next }) => {
    const { user } = ctx;
    if (user.role !== "admin") {
        throw new RpcError("FORBIDDEN", "Admins only");
    }
    return next({ ...ctx, user: { ...user, role: user.role } });
});
