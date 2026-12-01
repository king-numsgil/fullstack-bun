import { query } from "@/server/procedures.ts";

/**
 * `rpc.api.auth.me()`: the logged-in user, or null. As a live query it refetches when
 * the session changes, since logging in or out reconnects the WebSocket.
 */
export default query({
    handler: (ctx) => ctx.user,
});
