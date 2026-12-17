// OpenAI-compatible providers, spoken to with plain fetch: `GET {base}/models` for the Add
// model dropdown, and `POST {base}/chat/completions` with `stream: true`, read as server-sent
// events. Every request first checks that the base URL is HTTPS and that its host resolves to
// public addresses only: the server fetches what a user typed, which must not reach the
// droplet's own network (docs/decisions.md).
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "@numsgil/framework/server";

/** The providers offered with their address filled in: only a key to paste. */
export const PRESETS = {
    zai: { name: "Z.AI", baseUrl: "https://api.z.ai/api/paas/v4" },
    together: { name: "Together AI", baseUrl: "https://api.together.xyz/v1" },
    digitalocean: { name: "DigitalOcean Inference", baseUrl: "https://inference.do-ai.run/v1" },
} as const;

export type PresetId = keyof typeof PRESETS;
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

/** A refusal or failure from a provider (or of its address), worded for the person. */
export class ProviderError extends Error {}

/** Where to send, and the key to send with. */
export interface Endpoint {
    baseUrl: string;
    key: string;
}

/** A tool call as the wire carries it. */
export interface WireToolCall {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
}

export type WireContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** A message as sent to `/chat/completions`. */
export type WireMessage =
    | { role: "system"; content: string }
    | { role: "user"; content: string | WireContentPart[] }
    | { role: "assistant"; content: string; reasoning_content?: string; tool_calls?: WireToolCall[] }
    | { role: "tool"; tool_call_id: string; content: string };

/** A tool as offered to the model. */
export interface WireTool {
    type: "function";
    function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** Token counts, as providers report them (only these are kept). */
export interface Usage {
    promptTokens: number;
    completionTokens: number;
}

/** What a stream yields, in order. */
export type StreamEvent =
    | { type: "reasoning"; text: string }
    | { type: "content"; text: string }
    /** A piece of a tool call: `index` says which; `id` and `name` come once, `arguments` in parts. */
    | { type: "tool_call"; index: number; id?: string; name?: string; arguments?: string }
    | { type: "usage"; usage: Usage }
    | { type: "finish"; reason: string }
    /** The stream's closing `[DONE]`. */
    | { type: "done" }
    /** One data line received (each other event comes from one): for counting, and the last kept. */
    | { type: "chunk"; data: string };

/** Whether a host may be fetched: by default, only one resolving to public addresses. */
export type HostCheck = (url: URL) => Promise<void>;

/** The default check: HTTPS, and every address of the host public. */
export const publicHostsOnly: HostCheck = async (url) => {
    if (url.protocol !== "https:") {
        throw new ProviderError("A provider's address must start with https://");
    }
    const host = url.hostname.replace(/^\[|\]$/g, "");
    let addresses: { address: string }[];
    try {
        addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    } catch {
        throw new ProviderError(`${host} could not be found`);
    }
    if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
        throw new ProviderError(`${host} is not on the public internet`);
    }
};

/** A base URL as typed, checked and without its trailing slash: "https://host/v1". */
export function normalizeBaseUrl(value: string): string {
    const url = URL.parse(value.trim());
    if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
        throw new ProviderError("Not a valid address (https://...)");
    }
    url.search = "";
    url.hash = "";
    return url.href.replace(/\/+$/, "");
}

export interface ProviderClientOptions {
    /** Default: `publicHostsOnly`. Tests allow their fake on localhost. */
    checkHost?: HostCheck;
}

export type ProviderClient = ReturnType<typeof createProviderClient>;

/** How long a provider may take to start answering (a stream may then go on much longer). */
const CONNECT_TIMEOUT_MS = 120_000;

export function createProviderClient(options: ProviderClientOptions = {}) {
    const checkHost = options.checkHost ?? publicHostsOnly;

    /**
     * Sends a request once the host is checked. `signal` aborts it at any time; the timeout
     * only covers waiting for the answer to start (a stream may then go on much longer).
     */
    async function request(
        endpoint: Endpoint,
        path: string,
        init: { method: "GET" | "POST"; body?: string },
        signal: AbortSignal,
        timeoutMs: number,
    ): Promise<Response> {
        const url = new URL(`${endpoint.baseUrl}${path}`);
        await checkHost(url);
        const controller = new AbortController();
        const abort = () => controller.abort(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);
        try {
            const response = await fetch(url, {
                ...init,
                signal: controller.signal,
                // A redirect could lead anywhere, past the check.
                redirect: "error",
                headers: {
                    Authorization: `Bearer ${endpoint.key}`,
                    "Content-Type": "application/json",
                    Accept: init.method === "POST" ? "text/event-stream" : "application/json",
                },
            });
            if (!response.ok) {
                throw new ProviderError(await errorMessage(response));
            }
            return response;
        } catch (error) {
            if (signal.aborted || error instanceof ProviderError) {
                throw signal.aborted ? signal.reason : error;
            }
            throw new ProviderError(
                timedOut ? `${url.host} did not answer in time` : `${url.host} could not be reached`,
            );
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
        }
    }

    return {
        /** The ids the provider lists, sorted. */
        async models(endpoint: Endpoint): Promise<string[]> {
            const response = await request(
                endpoint,
                "/models",
                { method: "GET" },
                new AbortController().signal,
                15_000,
            );
            const body: unknown = await response.json().catch(() => null);
            // `{ data: [{ id }] }` (OpenAI), or a bare list (Together).
            const list = isRecord(body) && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
            const ids = list.flatMap((item: unknown) =>
                isRecord(item) && typeof item.id === "string" ? [item.id] : [],
            );
            return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
        },

        /**
         * Streams a completion: `body` is sent as is, with `stream: true` and usage asked for.
         * Aborting `signal` ends the stream (the loop then throws the abort). A stream that closes
         * without `[DONE]` simply ends: the caller tells it apart by the `done` event's absence.
         */
        async *stream(
            endpoint: Endpoint,
            body: Record<string, unknown>,
            signal: AbortSignal,
        ): AsyncGenerator<StreamEvent> {
            const response = await request(
                endpoint,
                "/chat/completions",
                {
                    method: "POST",
                    body: JSON.stringify({ ...body, stream: true, stream_options: { include_usage: true } }),
                },
                signal,
                CONNECT_TIMEOUT_MS,
            );
            if (!response.body) {
                throw new ProviderError("The provider sent no answer");
            }
            for await (const data of serverSentData(response.body, signal)) {
                yield { type: "chunk", data };
                if (data === "[DONE]") {
                    yield { type: "done" };
                    return;
                }
                let chunk: unknown;
                try {
                    chunk = JSON.parse(data);
                } catch {
                    continue;
                }
                yield* eventsOf(chunk);
            }
        },
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The error a provider answered with: its own message when it gives one. */
async function errorMessage(response: Response): Promise<string> {
    const text = await response.text().catch(() => "");
    let message = "";
    try {
        const body: unknown = JSON.parse(text);
        if (isRecord(body)) {
            const error = body.error;
            if (isRecord(error) && typeof error.message === "string") {
                message = error.message;
            } else if (typeof error === "string") {
                message = error;
            } else if (typeof body.message === "string") {
                message = body.message;
            } else if (typeof body.detail === "string") {
                message = body.detail;
            }
        }
    } catch {
        message = text.slice(0, 300);
    }
    return `The provider answered ${response.status}${message ? `: ${message}` : ""}`;
}

/** The `data:` payloads of an event stream, one per event. */
export async function* serverSentData(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<string> {
    const decoder = new TextDecoder();
    let buffer = "";
    let data: string[] = [];
    const reader = body.getReader();
    const onAbort = () => void reader.cancel().catch(() => undefined);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
        for (;;) {
            if (signal.aborted) {
                throw signal.reason;
            }
            const { done, value } = await reader.read();
            if (signal.aborted) {
                throw signal.reason;
            }
            buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
            let newline = buffer.search(/\r?\n|\r/);
            while (newline !== -1) {
                const line = buffer.slice(0, newline);
                const length = buffer.startsWith("\r\n", newline) ? 2 : 1;
                buffer = buffer.slice(newline + length);
                if (line === "") {
                    if (data.length > 0) {
                        yield data.join("\n");
                        data = [];
                    }
                } else if (line.startsWith("data:")) {
                    data.push(line.slice(line.startsWith("data: ") ? 6 : 5));
                }
                newline = buffer.search(/\r?\n|\r/);
            }
            if (done) {
                if (buffer.startsWith("data:")) {
                    data.push(buffer.slice(buffer.startsWith("data: ") ? 6 : 5));
                }
                if (data.length > 0) {
                    yield data.join("\n");
                }
                return;
            }
        }
    } finally {
        signal.removeEventListener("abort", onAbort);
        reader.releaseLock();
    }
}

/** What one chunk of a completion carries. */
function* eventsOf(chunk: unknown): Generator<StreamEvent> {
    if (!isRecord(chunk)) {
        return;
    }
    if (isRecord(chunk.error)) {
        throw new ProviderError(
            typeof chunk.error.message === "string" ? chunk.error.message : "The provider stopped with an error",
        );
    }
    const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
    if (isRecord(choice)) {
        const delta = isRecord(choice.delta) ? choice.delta : {};
        // Z.AI and DeepSeek say `reasoning_content`; some others `reasoning`.
        const reasoning = delta.reasoning_content ?? delta.reasoning;
        if (typeof reasoning === "string" && reasoning !== "") {
            yield { type: "reasoning", text: reasoning };
        }
        if (typeof delta.content === "string" && delta.content !== "") {
            yield { type: "content", text: delta.content };
        }
        if (Array.isArray(delta.tool_calls)) {
            for (const [position, call] of delta.tool_calls.entries()) {
                if (!isRecord(call)) {
                    continue;
                }
                const fn = isRecord(call.function) ? call.function : {};
                yield {
                    type: "tool_call",
                    index: typeof call.index === "number" ? call.index : position,
                    ...(typeof call.id === "string" && call.id !== "" ? { id: call.id } : {}),
                    ...(typeof fn.name === "string" && fn.name !== "" ? { name: fn.name } : {}),
                    ...(typeof fn.arguments === "string" && fn.arguments !== "" ? { arguments: fn.arguments } : {}),
                };
            }
        }
        if (typeof choice.finish_reason === "string") {
            yield { type: "finish", reason: choice.finish_reason };
        }
    }
    if (isRecord(chunk.usage)) {
        const prompt = chunk.usage.prompt_tokens;
        const completion = chunk.usage.completion_tokens;
        if (typeof prompt === "number" && typeof completion === "number") {
            yield { type: "usage", usage: { promptTokens: prompt, completionTokens: completion } };
        }
    }
}
