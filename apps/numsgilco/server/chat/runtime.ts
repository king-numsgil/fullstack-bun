// The server owns every reply: `start` writes its row and returns, and a job here streams it
// from the provider, pushing the text to open pages (`push` on the chat's tag) and saving it
// about every second. Closing the tab loses nothing. A turn may take several rounds: the model
// calls tools (the app's own, through the tool runner), sees their results and goes on, until it
// answers without one. A tool the project sets to "ask" pauses the turn (`awaiting_approval`)
// until the user answers; nothing runs meanwhile, so the pause survives a restart. A restart
// stops the replies left streaming, keeping their text.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser, ToolAnswer } from "@numsgil/framework/server";
import { queryTools } from "../fs/queries.ts";
import { bodyParams, mergeParams, type Params } from "./params.ts";
import {
    ProviderError,
    type Endpoint,
    type ProviderClient,
    type Usage,
    type WireMessage,
    type WireTool,
} from "./provider.ts";
import type { Secrets } from "./secrets.ts";
import { chatStore, type StoredMessage } from "./store.ts";
import { chatTag, userChatsTag } from "./tags.ts";
import type { ChatDelta, ChatModel, ChatProject, Round, RoundEnd, StepRender, ToolCallStep } from "./types.ts";

/** The app's tools, as the chat offers and runs them. */
export interface ChatTools {
    list: { name: string; description: string; inputSchema: Record<string, unknown>; readOnly: boolean }[];
    call(name: string, user: SessionUser, args: unknown): Promise<ToolAnswer>;
}

export interface ChatRuntimeOptions {
    db: SQL;
    /** Seals and opens provider keys; null without CHAT_SECRET (sending then fails, saying so). */
    secrets: Secrets | null;
    client: ProviderClient;
    /** The RPC server's `push` and `invalidate`. */
    push: (tag: string, data: unknown) => void;
    invalidate: (tags: readonly string[]) => void;
    tools: ChatTools | null;
    /** Between two pushes of streamed text. Default 50 ms. */
    pushMs?: number;
    /** Between two saves of a streaming reply. Default 1 s. */
    saveMs?: number;
}

/** A turn's rounds at most: a model calling tools forever stops there. */
export const MAX_ROUNDS = 20;

/** How much of each message the title model reads. */
const TITLE_SOURCE_CHARS = 4000;
const TITLE_MAX_CHARS = 80;
/** The fallback title: the first message's start. */
const FALLBACK_TITLE_CHARS = 60;

export const DEFAULT_TITLE_PROMPT =
    "Write a short title, at most six words, for the conversation below. Answer with the title only: no quotes, no punctuation at the end.";

export type ChatRuntime = ReturnType<typeof createChatRuntime>;

/** The first characters of a text, on one line. */
export function fallbackTitle(text: string): string {
    const line = text.replace(/\s+/g, " ").trim();
    return line.length > FALLBACK_TITLE_CHARS ? `${line.slice(0, FALLBACK_TITLE_CHARS - 1).trimEnd()}…` : line;
}

/** The renders in a tool's result: generate's and get_job's `renders`, get_render's `render`. */
export function rendersOf(data: unknown): StepRender[] {
    const one = (value: unknown): StepRender[] => {
        if (typeof value !== "object" || value === null) return [];
        const render = value as Record<string, unknown>;
        return typeof render.id === "string" &&
            typeof render.url === "string" &&
            typeof render.thumbUrl === "string" &&
            typeof render.width === "number" &&
            typeof render.height === "number"
            ? [
                  {
                      id: render.id,
                      url: render.url,
                      thumbUrl: render.thumbUrl,
                      width: render.width,
                      height: render.height,
                  },
              ]
            : [];
    };
    if (typeof data !== "object" || data === null) return [];
    const record = data as Record<string, unknown>;
    if (Array.isArray(record.renders)) return record.renders.flatMap(one);
    return one(record.render);
}

/** A project's prompt: its note's rendered Markdown while the user can read it, else its text. */
export async function projectPrompt(db: SQL, user: SessionUser, project: ChatProject): Promise<string> {
    if (project.noteId) {
        try {
            return (await queryTools.renderNoteById(db, user, project.noteId)).text;
        } catch (error) {
            if (!(error instanceof RpcError)) throw error;
        }
    }
    return project.systemPrompt;
}

/** The chat as the provider reads it: the system prompt, then each message, rounds unfolded. */
export function wireMessages(
    system: string,
    history: StoredMessage[],
    current: Round[],
    model: ChatModel,
): WireMessage[] {
    const messages: WireMessage[] = system.trim() ? [{ role: "system", content: system }] : [];
    const addRounds = (rounds: Round[]) => {
        for (const round of rounds) {
            // A call never answered (a turn stopped while it waited) cannot go: providers
            // refuse a tool call without its result.
            const answered = round.calls.filter((call) => call.result !== null);
            const reasoning = model.sendReasoning && round.reasoning ? { reasoning_content: round.reasoning } : {};
            if (round.content === "" && answered.length === 0 && !("reasoning_content" in reasoning)) continue;
            messages.push({
                role: "assistant",
                content: round.content,
                ...reasoning,
                ...(answered.length > 0
                    ? {
                          tool_calls: answered.map((call) => ({
                              id: call.id,
                              type: "function" as const,
                              function: { name: call.name, arguments: call.arguments || "{}" },
                          })),
                      }
                    : {}),
            });
            const images: StepRender[] = [];
            for (const call of answered) {
                messages.push({ role: "tool", tool_call_id: call.id, content: call.result?.text ?? "" });
                images.push(...(call.result?.renders ?? []));
            }
            // Tool messages are text: a model that sees images gets them as the user's.
            if (model.vision && images.length > 0) {
                messages.push({
                    role: "user",
                    content: [
                        { type: "text", text: "The images from the tool results above:" },
                        ...images.map((render) => ({ type: "image_url" as const, image_url: { url: render.url } })),
                    ],
                });
            }
        }
    };
    for (const message of history) {
        if (message.role === "user") {
            messages.push({ role: "user", content: message.content });
        } else {
            addRounds(
                message.steps.length > 0 ? message.steps : [{ reasoning: "", content: message.content, calls: [] }],
            );
        }
    }
    addRounds(current);
    return messages;
}

export function createChatRuntime(options: ChatRuntimeOptions) {
    const { db, client } = options;
    const pushMs = options.pushMs ?? 50;
    const saveMs = options.saveMs ?? 1000;
    /** The replies this process is streaming, to stop them. */
    const running = new Map<string, AbortController>();

    async function endpointFor(userId: number, model: ChatModel): Promise<Endpoint> {
        if (!model.active) throw new ProviderError(`${model.name} is no longer active: pick another model`);
        const provider = await chatStore.providerSecret(db, userId, model.providerId);
        if (!provider.keyCipher) throw new ProviderError(`${model.providerName} was removed`);
        if (!options.secrets) throw new ProviderError("The server has no CHAT_SECRET: it cannot read provider keys");
        return { baseUrl: provider.baseUrl, key: await options.secrets.open(provider.keyCipher) };
    }

    /** Streams one round into `round`, pushing and saving as it goes. */
    async function streamRound(
        endpoint: Endpoint,
        body: Record<string, unknown>,
        chatId: string,
        replyId: string,
        steps: Round[],
        signal: AbortSignal,
    ): Promise<Usage | null> {
        const index = steps.length - 1;
        const round = steps[index];
        if (!round) throw new Error("No round to stream into");
        const tag = chatTag(chatId);
        const pushed = { reasoning: 0, content: 0 };
        const flush = () => {
            for (const field of ["reasoning", "content"] as const) {
                const text = round[field].slice(pushed[field]);
                if (text === "") continue;
                const delta: ChatDelta = {
                    kind: "text",
                    id: replyId,
                    round: index,
                    field,
                    offset: pushed[field],
                    text,
                };
                options.push(tag, delta);
                pushed[field] = round[field].length;
            }
        };
        const parts = new Map<number, { id: string; name: string; arguments: string }>();
        let usage: Usage | null = null;
        let lastPush = 0;
        let lastSave = Date.now();
        const started = Date.now();
        const end: RoundEnd = { reason: null, done: false, chunks: 0, ms: 0 };
        let lastData = "";
        try {
            for await (const event of client.stream(endpoint, body, signal)) {
                if (event.type === "chunk") {
                    end.chunks += 1;
                    lastData = event.data;
                    continue;
                }
                if (event.type === "done") {
                    end.done = true;
                } else if (event.type === "finish") {
                    end.reason = event.reason;
                } else if (event.type === "reasoning" || event.type === "content") {
                    round[event.type] += event.text;
                } else if (event.type === "tool_call") {
                    const part = parts.get(event.index) ?? { id: "", name: "", arguments: "" };
                    if (event.id) part.id = event.id;
                    if (event.name) part.name += event.name;
                    if (event.arguments) part.arguments += event.arguments;
                    parts.set(event.index, part);
                } else if (event.type === "usage") {
                    usage = event.usage;
                }
                const now = Date.now();
                if (now - lastPush >= pushMs) {
                    flush();
                    lastPush = now;
                }
                if (now - lastSave >= saveMs) {
                    await chatStore.saveReply(db, replyId, { steps, status: "streaming" });
                    lastSave = now;
                }
            }
        } finally {
            flush();
            end.ms = Date.now() - started;
            round.end = end;
        }
        // Neither a finish reason nor [DONE]: the connection closed partway. Kept, and said.
        if (!end.done && end.reason === null) {
            console.warn(
                `Chat reply ${replyId}: the stream from ${endpoint.baseUrl} ended early after ${end.chunks} events ` +
                    `in ${end.ms} ms (${round.reasoning.length} reasoning and ${round.content.length} text chars); ` +
                    `last data: ${JSON.stringify(lastData.slice(0, 300))}`,
            );
            throw new ProviderError("The connection ended before the reply finished");
        }
        round.calls = [...parts.entries()]
            .sort(([a], [b]) => a - b)
            .map(([n, part]) => ({
                id: part.id || `call_${replyId}_${index}_${n}`,
                name: part.name,
                arguments: part.arguments,
                approval: "auto",
                result: null,
            }));
        return usage;
    }

    /** Runs a call the user allowed or the project lets run, or answers a refused one. */
    async function runCall(user: SessionUser, call: ToolCallStep, offered: Set<string>): Promise<ToolCallStep> {
        if (call.approval === "refused") {
            return { ...call, result: { text: "The user refused this call.", isError: true, renders: [] } };
        }
        if (!options.tools || !offered.has(call.name)) {
            return { ...call, result: { text: `No tool named "${call.name}" here.`, isError: true, renders: [] } };
        }
        let args: unknown;
        try {
            args = call.arguments.trim() === "" ? {} : JSON.parse(call.arguments);
        } catch {
            return { ...call, result: { text: "The arguments are not valid JSON.", isError: true, renders: [] } };
        }
        const answer = await options.tools.call(call.name, user, args);
        const text = answer.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
        return { ...call, result: { text, isError: answer.isError, renders: rendersOf(answer.data) } };
    }

    /** Takes a reply as far as it can go: rounds, tools, a pause for approval, or its end. Never rejects. */
    async function run(user: SessionUser, chatId: string, replyId: string): Promise<void> {
        const abort = new AbortController();
        running.set(replyId, abort);
        let steps: Round[] = [];
        let usage: Usage | null = null;
        try {
            const chat = await chatStore.chat(db, user.id, chatId);
            const reply = await chatStore.message(db, chatId, replyId);
            if (!reply.parentId) throw new Error("A reply without its message");
            steps = reply.steps.map((round) => ({ ...round, calls: [...round.calls] }));
            usage = reply.usage;
            const model = await chatStore.model(db, user.id, reply.modelId ?? chat.modelId);
            const project = await chatStore.project(db, user.id, chat.projectId);
            const endpoint = await endpointFor(user.id, model);
            const system = await projectPrompt(db, user, project);
            const history = await chatStore.path(db, chatId, reply.parentId);
            const settings = model.tools ? project.tools : {};
            const offered = (options.tools?.list ?? []).filter((tool) => settings[tool.name] !== undefined);
            const offeredNames = new Set(offered.map((tool) => tool.name));
            const wireTools: WireTool[] = offered.map((tool) => ({
                type: "function",
                function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
            }));
            const params: Params = reply.params ?? mergeParams(model.params, project.params, chat.params);

            for (;;) {
                const last = steps.at(-1);
                if (last && last.calls.some((call) => call.result === null)) {
                    if (last.calls.some((call) => call.approval === "pending")) {
                        await chatStore.saveReply(db, replyId, { steps, status: "awaiting_approval", usage });
                        options.invalidate([chatTag(chatId)]);
                        return;
                    }
                    const index = steps.length - 1;
                    for (const [n, call] of last.calls.entries()) {
                        if (call.result !== null) continue;
                        if (abort.signal.aborted) throw abort.signal.reason;
                        last.calls[n] = await runCall(user, call, offeredNames);
                        const delta: ChatDelta = { kind: "calls", id: replyId, round: index, calls: last.calls };
                        options.push(chatTag(chatId), delta);
                    }
                    await chatStore.saveReply(db, replyId, { steps, status: "streaming", usage });
                } else if (last && last.calls.length === 0) {
                    break;
                }
                if (steps.length >= MAX_ROUNDS) {
                    throw new ProviderError(`Stopped after ${MAX_ROUNDS} rounds of tool calls`);
                }
                steps.push({ reasoning: "", content: "", calls: [] });
                const body = {
                    ...bodyParams(params),
                    model: model.model,
                    messages: wireMessages(system, history, steps.slice(0, -1), model),
                    ...(wireTools.length > 0 ? { tools: wireTools } : {}),
                };
                const roundUsage = await streamRound(endpoint, body, chatId, replyId, steps, abort.signal);
                if (roundUsage) {
                    usage = {
                        promptTokens: roundUsage.promptTokens,
                        completionTokens: (usage?.completionTokens ?? 0) + roundUsage.completionTokens,
                    };
                }
                const round = steps.at(-1);
                if (round) {
                    round.calls = round.calls.map((call) =>
                        settings[call.name] === "ask" ? { ...call, approval: "pending" } : call,
                    );
                    if (round.calls.length > 0) {
                        options.push(chatTag(chatId), {
                            kind: "calls",
                            id: replyId,
                            round: steps.length - 1,
                            calls: round.calls,
                        } satisfies ChatDelta);
                    }
                }
            }
            await chatStore.saveReply(db, replyId, { steps, status: "done", usage });
            options.invalidate([chatTag(chatId)]);
            void title(user, chatId, history, steps);
        } catch (error) {
            const stopped = abort.signal.aborted;
            const message = stopped
                ? null
                : error instanceof ProviderError || error instanceof RpcError
                  ? error.message
                  : "The reply failed on the server";
            if (!stopped && !(error instanceof ProviderError || error instanceof RpcError)) {
                console.error(`Chat reply ${replyId} failed:`, error);
            }
            await chatStore
                .saveReply(db, replyId, { steps, status: stopped ? "stopped" : "error", usage, error: message })
                .catch((saveError: unknown) => console.error(`Saving reply ${replyId} failed:`, saveError));
            options.invalidate([chatTag(chatId)]);
        } finally {
            running.delete(replyId);
        }
    }

    /** After a chat's first reply: a title from the user's title model, unless they named it. */
    async function title(user: SessionUser, chatId: string, history: StoredMessage[], steps: Round[]): Promise<void> {
        try {
            if (history.length !== 1) return;
            const chat = await chatStore.chat(db, user.id, chatId);
            if (chat.titleSet) return;
            const settings = await chatStore.settings(db, user.id);
            if (!settings.titleModelId) return;
            const model = await chatStore.model(db, user.id, settings.titleModelId);
            const endpoint = await endpointFor(user.id, model);
            const question = (history[0]?.content ?? "").slice(0, TITLE_SOURCE_CHARS);
            const answer = (steps.at(-1)?.content ?? "").slice(0, TITLE_SOURCE_CHARS);
            const body = {
                ...bodyParams(model.params),
                model: model.model,
                messages: [
                    { role: "system", content: settings.titlePrompt.trim() || DEFAULT_TITLE_PROMPT },
                    { role: "user", content: `User:\n${question}\n\nAssistant:\n${answer}` },
                ],
            };
            let text = "";
            for await (const event of client.stream(endpoint, body, AbortSignal.timeout(120_000))) {
                if (event.type === "content") text += event.text;
            }
            const made = text
                .split("\n")
                .map((line) => line.trim())
                .find((line) => line !== "")
                ?.replace(/^["'“”*#\s]+|["'“”*\s.]+$/g, "")
                .slice(0, TITLE_MAX_CHARS);
            if (made && (await chatStore.setGeneratedTitle(db, chatId, made))) {
                options.invalidate([chatTag(chatId), userChatsTag(user.id)]);
            }
        } catch (error) {
            // The first message's start stays: a title is not worth an error.
            if (!(error instanceof ProviderError || error instanceof RpcError)) {
                console.error(`Titling chat ${chatId} failed:`, error);
            }
        }
    }

    return {
        /** Replies to `parentId` (a user's message) with the chat's model: the reply's id. */
        async reply(user: SessionUser, chatId: string, parentId: string): Promise<string> {
            const chat = await chatStore.chat(db, user.id, chatId);
            const model = await chatStore.model(db, user.id, chat.modelId);
            if (!model.active) throw new RpcError("CONFLICT", `${model.name} is no longer active: pick another model`);
            const project = await chatStore.project(db, user.id, chat.projectId);
            const params = mergeParams(model.params, project.params, chat.params);
            const replyId = await chatStore.addReply(db, chatId, parentId, model.id, params);
            await chatStore.updateChat(db, user.id, chatId, { currentLeaf: replyId });
            options.invalidate([chatTag(chatId), userChatsTag(user.id)]);
            void run(user, chatId, replyId);
            return replyId;
        },

        /** The user answered a call waiting for approval; once none waits, the turn goes on. */
        async answer(
            user: SessionUser,
            chatId: string,
            replyId: string,
            callId: string,
            allow: boolean,
        ): Promise<void> {
            await chatStore.chat(db, user.id, chatId);
            const reply = await chatStore.message(db, chatId, replyId);
            const last = reply.steps.at(-1);
            const call = last?.calls.find((each) => each.id === callId);
            if (reply.status !== "awaiting_approval" || !last || !call || call.approval !== "pending") {
                throw new RpcError("CONFLICT", "That call is not waiting for an answer");
            }
            call.approval = allow ? "allowed" : "refused";
            const waiting = last.calls.some((each) => each.approval === "pending");
            await chatStore.saveReply(db, replyId, {
                steps: reply.steps,
                status: waiting ? "awaiting_approval" : "streaming",
                usage: reply.usage,
            });
            options.invalidate([chatTag(chatId)]);
            if (!waiting) void run(user, chatId, replyId);
        },

        /** Stops a reply: streaming, or waiting for approval (its waiting calls are then refused). */
        async stop(user: SessionUser, chatId: string, replyId: string): Promise<void> {
            await chatStore.chat(db, user.id, chatId);
            const controller = running.get(replyId);
            if (controller) {
                controller.abort();
                return;
            }
            const reply = await chatStore.message(db, chatId, replyId);
            if (reply.status === "awaiting_approval" || reply.status === "streaming") {
                await chatStore.saveReply(db, replyId, { steps: reply.steps, status: "stopped", usage: reply.usage });
                options.invalidate([chatTag(chatId)]);
            }
        },

        /** Whether this process is streaming the reply. */
        isRunning: (replyId: string) => running.has(replyId),

        /** Stops the replies a previous process left streaming. */
        async resume(): Promise<number> {
            const stopped = await chatStore.stopLeftovers(db);
            for (const chatId of new Set(stopped.map((row) => row.chatId))) options.invalidate([chatTag(chatId)]);
            return stopped.length;
        },
    };
}
