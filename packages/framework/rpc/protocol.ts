// WebSocket wire format, shared by server and client. Envelopes are JSON;
// procedure inputs and results inside them are seroval trees.
import type { SerovalJSON } from "./codec.ts";
import type { RpcErrorPayload } from "./errors.ts";

export type ClientMessage =
    /**
     * `live`: a live query. Once it succeeds, the server subscribes the socket to its
     * tags: there is no way to subscribe to a tag without running a query that returns it.
     */
    | { t: "call"; id: number; key: string; input?: SerovalJSON; live?: true }
    /** The client no longer needs these tags (its last live query using them stopped). */
    | { t: "unsub"; tags: string[] };

export type ServerMessage =
    | { t: "result"; id: number; ok: true; data: SerovalJSON; tags: string[] }
    | { t: "result"; id: number; ok: false; error: RpcErrorPayload }
    | { t: "invalidate"; tags: string[] }
    /** Data the server pushed on a tag (`push()`), to the sockets that hear its invalidations. */
    | { t: "push"; tag: string; data: SerovalJSON };

/** The Bun pub/sub topic a socket joins to hear about invalidations of `tag`. */
export const topicFor = (tag: string) => `rpc:tag:${tag}`;
