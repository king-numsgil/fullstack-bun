// WebSocket wire format, shared by server and client. Envelopes are JSON;
// procedure inputs and results inside them are seroval trees.
import type { SerovalJSON } from "./codec.ts";
import type { RpcErrorPayload } from "./errors.ts";

export type ClientMessage =
    | { t: "call"; id: number; key: string; input?: SerovalJSON }
    | { t: "sub"; tags: string[] }
    | { t: "unsub"; tags: string[] };

export type ServerMessage =
    | { t: "result"; id: number; ok: true; data: SerovalJSON; tags: string[] }
    | { t: "result"; id: number; ok: false; error: RpcErrorPayload }
    | { t: "invalidate"; tags: string[] };

/** The Bun pub/sub topic a socket joins to hear about invalidations of `tag`. */
export const topicFor = (tag: string) => `rpc:tag:${tag}`;
