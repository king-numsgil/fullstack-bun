// push(tag, data): data sent to the sockets that hear a tag's invalidations, on a small
// server of its own. The browser client runs here too (Bun has WebSocket), given a URL.
import { afterAll, beforeAll, expect, test } from "bun:test";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { createRpcClient, type RpcClient } from "@numsgil/framework/rpc/client";
import { createProcedures, createRpcServer } from "@numsgil/framework/server";

const { query } = createProcedures<null>();

const procedures = {
    /** A room's state; "secret" is refused, so its tag is never this socket's to hear. */
    room: query({
        input: z.object({ id: z.string() }),
        handler: (_ctx, input) => {
            if (input.id === "secret") {
                throw new RpcError("FORBIDDEN", "Not yours");
            }
            return `room ${input.id}`;
        },
        tags: (input) => [`room:${input.id}`],
    }),
};

let server: Bun.Server<unknown>;
let rpc: ReturnType<typeof createRpcServer<typeof procedures, null>>;
const clients: RpcClient<typeof procedures>[] = [];

beforeAll(() => {
    rpc = createRpcServer({ procedures, context: () => null });
    server = Bun.serve({ port: 0, routes: rpc.routes, websocket: rpc.websocket }) as Bun.Server<unknown>;
});

afterAll(async () => {
    for (const client of clients) {
        client.close();
    }
    await server.stop(true);
});

function connect(): RpcClient<typeof procedures> {
    const url = new URL("/_rpc", server.url);
    url.protocol = "ws:";
    const client = createRpcClient<typeof procedures>({ url: url.href });
    clients.push(client);
    return client;
}

/** Collects what a client hears on a tag. */
function listen(client: RpcClient<typeof procedures>, tag: string) {
    const heard: unknown[] = [];
    const stop = client.onPush(tag, (data) => heard.push(data));
    return { heard, stop };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
    const started = Date.now();
    while (!condition()) {
        if (Date.now() - started > timeoutMs) {
            throw new Error("Timed out");
        }
        await Bun.sleep(10);
    }
}

test("a socket hears pushes on a tag once a live query returned it, as seroval", async () => {
    const client = connect();
    const { heard, stop } = listen(client, "room:a");
    await client.call("room", { id: "a" }, { live: true });

    const at = new Date("2026-12-16T12:00:00Z");
    rpc.push("room:a", { text: "Hello", at });
    await waitFor(() => heard.length === 1);
    expect(heard[0]).toEqual({ text: "Hello", at });
    expect((heard[0] as { at: unknown }).at).toBeInstanceOf(Date);
    stop();
});

test("without a live query, or with a refused one, nothing arrives", async () => {
    const plain = connect();
    const refused = connect();
    const watcher = connect();
    const fromPlain = listen(plain, "room:b");
    const fromRefused = listen(refused, "room:secret");
    const fromWatcher = listen(watcher, "room:b");
    // A plain call (not live) subscribes nothing.
    await plain.call("room", { id: "b" });
    await expect(refused.call("room", { id: "secret" }, { live: true })).rejects.toThrow("Not yours");
    await watcher.call("room", { id: "b" }, { live: true });

    rpc.push("room:b", "one");
    rpc.push("room:secret", "hidden");
    // The watcher hearing it means the others had their chance (one server, in order).
    await waitFor(() => fromWatcher.heard.length === 1);
    await Bun.sleep(50);
    expect(fromPlain.heard).toEqual([]);
    expect(fromRefused.heard).toEqual([]);
});

test("the socket stays subscribed while a push listener or a live query still needs the tag", async () => {
    const client = connect();
    const pushes = listen(client, "room:c");
    let invalidations = 0;
    const stopInvalidate = client.onInvalidate(["room:c"], () => invalidations++);
    await client.call("room", { id: "c" }, { live: true });

    // The live query's listener stops; the push listener keeps the subscription.
    stopInvalidate();
    await Bun.sleep(50);
    rpc.push("room:c", 1);
    await waitFor(() => pushes.heard.length === 1);

    // The push listener stops too: the client unsubscribes, and nothing more arrives.
    const other = listen(client, "room:other");
    pushes.stop();
    await Bun.sleep(50);
    rpc.push("room:c", 2);
    await Bun.sleep(50);
    expect(pushes.heard).toEqual([1]);
    other.stop();
});

test("the same subscription carries invalidations and pushes, in the order sent", async () => {
    const client = connect();
    const events: string[] = [];
    const stopPush = client.onPush("room:d", (data) => events.push(`push ${String(data)}`));
    const stopInvalidate = client.onInvalidate(["room:d"], () => events.push("invalidate"));
    await client.call("room", { id: "d" }, { live: true });

    rpc.push("room:d", "x");
    rpc.push("room:d", "y");
    rpc.invalidate(["room:d"]);
    await waitFor(() => events.length === 3);
    expect(events).toEqual(["push x", "push y", "invalidate"]);
    stopPush();
    stopInvalidate();
});
