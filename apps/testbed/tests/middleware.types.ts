// Compile-time checks for middleware and guard(), the way server/api.gen.ts uses them.
// Each "expect error" directive below fails `bun check` if its line stops being a type
// error. Never executed.
import type { RpcClient } from "@numsgil/framework/rpc/client.ts";
import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { chain, createProcedures, guard } from "@numsgil/framework/rpc/procedure.ts";
import { createRpcServer } from "@numsgil/framework/rpc/server.ts";

interface BaseContext {
    token: string | undefined;
}
interface AuthedContext extends BaseContext {
    user: { name: string };
}
interface AdminContext extends AuthedContext {
    admin: true;
}

const base = createProcedures<BaseContext>();
const authed = createProcedures<AuthedContext>();

const requireUser = base.middleware<AuthedContext>(async ({ ctx, next }) => {
    if (!ctx.token) {
        throw new RpcError("UNAUTHORIZED", "Log in first");
    }
    return next({ ...ctx, user: { name: ctx.token } });
});
const requireAdmin = authed.middleware<AdminContext>(async ({ ctx, next }) => {
    if (ctx.user.name !== "admin") {
        throw new RpcError("FORBIDDEN", "Admins only");
    }
    return next({ ...ctx, admin: true });
});

const whoAmI = authed.query({ handler: (ctx) => ctx.user.name });
const ping = base.query({ handler: () => "pong" });
const adminOnly = createProcedures<AdminContext>().mutation({ handler: (ctx) => ctx.admin });

export function guardChecks() {
    // A procedure using ctx.user, behind the middleware that provides it.
    const ok = guard(requireUser, whoAmI);
    // A public-builder procedure in an authed folder: fine, it just ignores ctx.user.
    const stricter = guard(requireUser, ping);
    // Nested folders: the outer middleware feeds the inner one.
    const nested = guard(requireUser, guard(requireAdmin, adminOnly));
    // Swapped folders: requireUser only gives AuthedContext, adminOnly needs AdminContext.
    // @ts-expect-error: the inner guard does not provide ctx.admin
    const wrongOrder = guard(requireAdmin, guard(requireUser, adminOnly));
    return { ok, stricter, nested, wrongOrder };
}

export function chainChecks() {
    const logging = base.middleware(async ({ ctx, next }) => next(ctx));
    // Each step takes what the previous gives; the result goes from the first's input to the last's output.
    const both = chain(logging, requireUser, requireAdmin);
    const ok = guard(both, adminOnly);
    // @ts-expect-error: requireAdmin needs ctx.user, and logging does not give it
    const missingStep = chain(logging, requireAdmin);
    // @ts-expect-error: the chain ends at AuthedContext; adminOnly needs ctx.admin
    const notEnough = guard(chain(logging, requireUser), adminOnly);
    return { ok, missingStep, notEnough };
}

export function missingMiddlewareChecks() {
    const logging = base.middleware(async ({ ctx, next }) => next(ctx));
    const tree = {
        // @ts-expect-error: whoAmI needs ctx.user, and nothing above it provides one
        me: guard(logging, whoAmI),
    };
    return tree;
}

export function serverChecks() {
    const context = (): BaseContext => ({ token: undefined });
    // Everything accepts BaseContext, directly or through its middleware.
    const ok = createRpcServer({ context, procedures: { ping, me: guard(requireUser, whoAmI) } });
    // No middleware at all above it: no guard() call to catch it, so the server does.
    // @ts-expect-error: whoAmI needs ctx.user, and the context has none
    const bare = createRpcServer({ context, procedures: { me: whoAmI } });
    return { ok, bare };
}

export async function clientChecks() {
    // guard() keeps what the client sees: input and output types are unchanged.
    const tree = { me: guard(requireUser, whoAmI), admin: { run: guard(requireUser, guard(requireAdmin, adminOnly)) } };
    const rpc = {} as RpcClient<typeof tree>;
    const name: string = await rpc.api.me();
    const admin: true = await rpc.api.admin.run();
    // @ts-expect-error: me returns a string
    const wrong: number = await rpc.api.me();
    return { name, admin, wrong };
}
