// A fake OpenAI-compatible provider for the chat's tests: `/models` lists `models`, and each
// `/chat/completions` streams the next scripted answer (or echoes the last user message), as
// server-sent events. It keeps every request it got. The real providers are never called.

/** One scripted answer: text and reasoning in pieces, tool calls, or an error status. */
export interface Script {
    reasoning?: string[];
    content?: string[];
    calls?: { name: string; arguments: string }[];
    /** Answer with this HTTP status and message instead. */
    error?: { status: number; message: string };
    /** Between two chunks (a slow stream, to stop it). */
    delayMs?: number;
    /** The finish reason sent at the end (default: "stop", or "tool_calls" with calls). */
    finish?: string;
    /** Close the connection after the text, with no finish reason, usage or [DONE]. */
    cut?: boolean;
}

export interface FakeProvider {
    url: string;
    key: string;
    models: string[];
    /** Answers to give, in order; when empty, it echoes "Echo: <last user message>". */
    scripts: Script[];
    /** The bodies of every `/chat/completions` request, in order. */
    requests: Record<string, unknown>[];
    stop(): Promise<void>;
}

export function startFakeProvider(key = "sk-test-key-1234"): FakeProvider {
    const fake: Omit<FakeProvider, "url" | "stop"> = {
        key,
        models: ["fake/model-a", "fake/model-b"],
        scripts: [],
        requests: [],
    };

    const sse = (data: unknown) => `data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
    const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({
        id: "chunk",
        choices: [{ index: 0, delta, finish_reason: finish }],
    });

    const server = Bun.serve({
        port: 0,
        idleTimeout: 0,
        async fetch(request) {
            if (request.headers.get("authorization") !== `Bearer ${fake.key}`) {
                return Response.json({ error: { message: "Invalid API key" } }, { status: 401 });
            }
            const path = new URL(request.url).pathname;
            if (path.endsWith("/models")) {
                return Response.json({ data: fake.models.map((id) => ({ id, object: "model" })) });
            }
            if (!path.endsWith("/chat/completions")) {
                return new Response("Not found", { status: 404 });
            }
            const body = (await request.json()) as Record<string, unknown>;
            fake.requests.push(body);
            const messages = Array.isArray(body.messages)
                ? (body.messages as { role: string; content: unknown }[])
                : [];
            const lastUser = [...messages].reverse().find((message) => message.role === "user");
            const script = fake.scripts.shift() ?? {
                content: [`Echo: ${typeof lastUser?.content === "string" ? lastUser.content : "?"}`],
            };
            if (script.error) {
                return Response.json({ error: { message: script.error.message } }, { status: script.error.status });
            }
            const events: string[] = [];
            for (const text of script.reasoning ?? []) events.push(sse(chunk({ reasoning_content: text })));
            for (const text of script.content ?? []) events.push(sse(chunk({ content: text })));
            for (const [index, call] of (script.calls ?? []).entries()) {
                events.push(
                    sse(
                        chunk({
                            tool_calls: [{ index, id: `call_${index}`, function: { name: call.name, arguments: "" } }],
                        }),
                    ),
                );
                events.push(sse(chunk({ tool_calls: [{ index, function: { arguments: call.arguments } }] })));
            }
            if (!script.cut) {
                events.push(sse(chunk({}, script.finish ?? (script.calls?.length ? "tool_calls" : "stop"))));
                events.push(sse({ id: "usage", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
                events.push(sse("[DONE]"));
            }
            const delay = script.delayMs ?? 0;
            const stream = new ReadableStream<Uint8Array>({
                async start(controller) {
                    const encoder = new TextEncoder();
                    try {
                        for (const event of events) {
                            if (delay > 0) await Bun.sleep(delay);
                            controller.enqueue(encoder.encode(event));
                        }
                        controller.close();
                    } catch {
                        // The client hung up (a stopped reply).
                    }
                },
            });
            return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
        },
    });
    return {
        ...fake,
        get scripts() {
            return fake.scripts;
        },
        set scripts(value) {
            fake.scripts = value;
        },
        url: `${server.url.href.replace(/\/$/, "")}/v1`,
        stop: () => server.stop(true),
    };
}
