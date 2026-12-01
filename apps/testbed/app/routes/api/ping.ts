import { query } from "@/server/procedures.ts";

/** GET /api/ping, `rpc.api.ping()`. */
export default query({
    handler: () => "pong",
});
