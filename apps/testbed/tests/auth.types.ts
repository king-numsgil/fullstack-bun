// Compile-time checks for ctx.user: possibly null in general, never null with the `authed` builders.
import { authed, query } from "@/server/procedures.ts";

// Below (authed)/, the middleware guarantees a user.
authed.query({ handler: (ctx) => ctx.user.username });

// Elsewhere ctx.user may be null, so it has to be checked first.
query({
    handler: (ctx) => {
        // @ts-expect-error ctx.user is SessionUser | null here
        return ctx.user.username;
    },
});
query({ handler: (ctx) => ctx.user?.username ?? null });
