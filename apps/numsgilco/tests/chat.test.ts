// The LLM chat's server (app/routes/api/(authed)/chat/, server/chat/) over HTTP and the socket,
// against a fake provider: providers and keys, models, projects, replies streamed and saved,
// branches, tools and their approval, reasoning sent back, stopping, errors, titles, export, and
// who may see what.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, decode, encode, type ServerMessage, type TestDatabase } from "@numsgil/framework/testing";
import { normalizeBaseUrl, publicHostsOnly } from "@/server/chat/provider.ts";
import { createSecrets } from "@/server/chat/secrets.ts";
import type { ChatSetup, ChatSidebar } from "@/server/chat/actions.ts";
import type { ChatDelta, ChatModel, ChatOutline, ChatProject, ChatProvider, MessageBody } from "@/server/chat/types.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";
import { startFakeProvider, type FakeProvider } from "./fake-provider.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let provider: FakeProvider;
let owner: TestUser;
let other: TestUser;

beforeAll(async () => {
    database = await createTestDatabase();
    provider = startFakeProvider();
    server = startServer({
        port: 0,
        db: database.db,
        discord: fakeDiscord.login,
        // The fake is on localhost, over http: let it through.
        chat: { secrets: createSecrets("a test secret, long enough"), checkHost: async () => {} },
    });
    [owner, other] = await Promise.all([signUp(server.url), signUp(server.url)]);
});

afterAll(async () => {
    await server.stop(true);
    await provider.stop();
    await database.drop();
});

/** Calls `key` as `user`, expecting a 200, and returns the answer. */
async function ok<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (response.status !== 200) {
        throw new Error(`${key} answered ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as T;
}

/** The error code and message `key` answers with. */
async function refused(user: TestUser, key: string, input?: unknown): Promise<{ code: string; message: string }> {
    const response = await call(server.url, user, key, input);
    expect(response.status).not.toBe(200);
    return ((await response.json()) as { error: { code: string; message: string } }).error;
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 5000): Promise<T> {
    const started = Date.now();
    for (;;) {
        const value = await read();
        if (done(value)) return value;
        if (Date.now() - started > timeoutMs) throw new Error(`Timed out; last: ${JSON.stringify(value)}`);
        await Bun.sleep(20);
    }
}

const outline = (chatId: string, user = owner) =>
    ok<ChatOutline & { promptNote: string | null }>(user, "chat.chats.outline", { id: chatId });
const bodies = (chatId: string, ids: string[]) => ok<MessageBody[]>(owner, "chat.chats.messages", { id: chatId, ids });

/** Waits for the reply to leave `streaming`, then gives its body. */
async function settled(chatId: string, replyId: string): Promise<MessageBody> {
    await waitFor(
        () => outline(chatId),
        (value) => value.messages.some((message) => message.id === replyId && message.status !== "streaming"),
    );
    const [body] = await bodies(chatId, [replyId]);
    if (!body) throw new Error("No such reply");
    return body;
}

/** A provider, a model of it and a project, for one test. */
async function setUp(options: { tools?: boolean; sendReasoning?: boolean; vision?: boolean } = {}) {
    const added = await ok<ChatProvider>(owner, "chat.providers.add", {
        preset: null,
        name: `Fake ${crypto.randomUUID().slice(0, 6)}`,
        baseUrl: provider.url,
        key: provider.key,
    });
    const model = await ok<ChatModel>(owner, "chat.models.add", { providerId: added.id, model: "fake/model-a" });
    await ok(owner, "chat.models.update", { id: model.id, ...options });
    const project = await ok<ChatProject>(owner, "chat.projects.add", { name: "Tavern" });
    await ok(owner, "chat.projects.update", { id: project.id, systemPrompt: "You are Oriane." });
    return { provider: added, model, project };
}

async function start(projectId: string, modelId: string, content: string) {
    return ok<{ chatId: string; messageId: string; replyId: string }>(owner, "chat.chats.start", {
        projectId,
        modelId,
        content,
    });
}

test("a provider is kept only once its key works, and its key never comes back", async () => {
    const wrong = await refused(owner, "chat.providers.add", {
        preset: null,
        baseUrl: provider.url,
        key: "sk-wrong",
    });
    expect(wrong).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("Invalid API key") });

    const added = await ok<ChatProvider>(owner, "chat.providers.add", {
        preset: null,
        name: "Fake",
        baseUrl: `${provider.url}/`,
        key: provider.key,
    });
    expect(added).toMatchObject({ name: "Fake", baseUrl: provider.url, keyHint: "1234", removed: false });
    const setup = await ok<ChatSetup>(owner, "chat.setup");
    expect(JSON.stringify(setup)).not.toContain(provider.key);
    expect(setup.canStoreKeys).toBe(true);
    expect(setup.presets.map((preset) => preset.id)).toEqual(["zai", "together", "digitalocean"]);
    // The tools a project may offer are the app's MCP tools.
    expect(setup.tools.map((tool) => tool.name)).toContain("read_file");
    expect(setup.tools.find((tool) => tool.name === "read_file")?.readOnly).toBe(true);
    expect(setup.tools.find((tool) => tool.name === "write_file")?.readOnly).toBe(false);

    // Stored sealed: the row holds no trace of it.
    const [row] = await database.db<{ cipher: Uint8Array }[]>`
        select key_cipher as cipher from chat_providers where id = ${added.id}`;
    expect(new TextDecoder().decode(row?.cipher)).not.toContain(provider.key);

    // Its list, for the Add model dropdown.
    expect(await ok(owner, "chat.providers.listed", { id: added.id })).toEqual([
        { id: "fake/model-a", added: false },
        { id: "fake/model-b", added: false },
    ]);
    // Someone else's provider is not there for them.
    expect((await refused(other, "chat.providers.listed", { id: added.id })).code).toBe("NOT_FOUND");
});

test("base URLs: HTTPS to public addresses only", async () => {
    expect(normalizeBaseUrl(" https://api.example.com/v1/ ")).toBe("https://api.example.com/v1");
    expect(() => normalizeBaseUrl("ftp://example.com")).toThrow();
    const check = (url: string) => publicHostsOnly(new URL(url));
    await expect(check("http://api.z.ai/v1")).rejects.toThrow("https://");
    await expect(check("https://127.0.0.1/v1")).rejects.toThrow("not on the public internet");
    await expect(check("https://10.1.2.3/v1")).rejects.toThrow("not on the public internet");
    await expect(check("https://[::1]/v1")).rejects.toThrow("not on the public internet");
    await expect(check("https://localhost/v1")).rejects.toThrow("not on the public internet");
    await expect(check("https://8.8.8.8/v1")).resolves.toBeUndefined();
});

test("a chat starts with its first message, streams its reply and keeps it", async () => {
    const { model, project } = await setUp();
    provider.scripts.push({ reasoning: ["Think", "ing"], content: ["Hello", " there"] });
    const { chatId, messageId, replyId } = await start(project.id, model.id, "Hi\nwho are you?");

    const reply = await settled(chatId, replyId);
    expect(reply).toMatchObject({
        role: "assistant",
        status: "done",
        content: "Hello there",
        steps: [{ reasoning: "Thinking", content: "Hello there", calls: [] }],
        usage: { promptTokens: 10, completionTokens: 5 },
        parentId: messageId,
    });
    expect(reply.html).toContain("<p>Hello there</p>");

    const { chat, messages } = await outline(chatId);
    expect(chat).toMatchObject({ title: "Hi who are you?", currentLeaf: replyId, projectId: project.id });
    expect(messages.map((message) => [message.id, message.parentId, message.role])).toEqual([
        [messageId, null, "user"],
        [replyId, messageId, "assistant"],
    ]);

    // The provider got the project's prompt, the message and the merged parameters.
    const sent = provider.requests.at(-1);
    expect(sent).toMatchObject({
        model: "fake/model-a",
        stream: true,
        messages: [
            { role: "system", content: "You are Oriane." },
            { role: "user", content: "Hi\nwho are you?" },
        ],
    });
    expect(sent?.tools).toBeUndefined();

    const sidebar = await ok<ChatSidebar>(owner, "chat.sidebar");
    expect(sidebar.chats.map((each) => each.id)).toContain(chatId);
    // Nobody else sees it.
    expect((await refused(other, "chat.chats.outline", { id: chatId })).code).toBe("NOT_FOUND");
    expect((await refused(other, "chat.chats.messages", { id: chatId, ids: [replyId] })).code).toBe("NOT_FOUND");
    expect((await refused(other, "chat.chats.send", { id: chatId, parentId: replyId, content: "hey" })).code).toBe(
        "NOT_FOUND",
    );
});

test("parameters layer model → project → chat; the reply keeps what was sent", async () => {
    const { model, project } = await setUp();
    await ok(owner, "chat.models.update", {
        id: model.id,
        params: { temperature: 0.5, top_p: 0.9, reasoning_effort: "max" },
    });
    await ok(owner, "chat.projects.update", {
        id: project.id,
        params: { temperature: 0.8, extra: { thinking: { type: "enabled" } } },
    });
    const first = await start(project.id, model.id, "one");
    await settled(first.chatId, first.replyId);
    await ok(owner, "chat.chats.update", {
        id: first.chatId,
        params: { top_p: 0.5, max_tokens: 100, reasoning_effort: "low" },
    });
    const second = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: first.chatId,
        parentId: first.replyId,
        content: "two",
    });
    const reply = await settled(first.chatId, second.replyId);
    expect(provider.requests.at(-1)).toMatchObject({
        temperature: 0.8,
        top_p: 0.5,
        max_tokens: 100,
        reasoning_effort: "low",
        thinking: { type: "enabled" },
    });
    expect(reply.params).toEqual({
        temperature: 0.8,
        top_p: 0.5,
        max_tokens: 100,
        reasoning_effort: "low",
        extra: { thinking: { type: "enabled" } },
    });
    // A value no provider names is refused.
    expect(
        (await refused(owner, "chat.chats.update", { id: first.chatId, params: { reasoning_effort: "extreme" } })).code,
    ).toBe("INVALID_INPUT");
    // The second turn carries the first.
    expect(provider.requests.at(-1)?.messages).toEqual([
        { role: "system", content: "You are Oriane." },
        { role: "user", content: "one" },
        { role: "assistant", content: "Echo: one" },
        { role: "user", content: "two" },
    ]);
});

test("regenerate, resend and select make and follow branches", async () => {
    const { model, project } = await setUp();
    const { chatId, messageId, replyId } = await start(project.id, model.id, "first");
    await settled(chatId, replyId);

    provider.scripts.push({ content: ["Another take"] });
    const again = await ok<{ replyId: string }>(owner, "chat.chats.regenerate", { id: chatId, replyId });
    expect((await settled(chatId, again.replyId)).content).toBe("Another take");
    let { chat, messages } = await outline(chatId);
    expect(chat.currentLeaf).toBe(again.replyId);
    expect(messages.filter((message) => message.parentId === messageId).map((message) => message.id)).toEqual([
        replyId,
        again.replyId,
    ]);

    // Your message, edited: a sibling and its reply; the old branch stays.
    const edited = await ok<{ messageId: string; replyId: string }>(owner, "chat.chats.resend", {
        id: chatId,
        messageId,
        content: "first, edited",
    });
    expect((await settled(chatId, edited.replyId)).content).toBe("Echo: first, edited");
    ({ chat, messages } = await outline(chatId));
    expect(chat.currentLeaf).toBe(edited.replyId);
    expect(messages.filter((message) => message.parentId === null)).toHaveLength(2);

    // Back to the first branch: its latest reply is the leaf.
    await ok(owner, "chat.chats.select", { id: chatId, messageId });
    expect((await outline(chatId)).chat.currentLeaf).toBe(again.replyId);

    // A reply edited in place keeps its id; its version moves.
    const before = (await outline(chatId)).messages.find((message) => message.id === again.replyId)?.version ?? 0;
    await ok(owner, "chat.chats.edit", { id: chatId, messageId: again.replyId, content: "Fixed take" });
    const [fixed] = await bodies(chatId, [again.replyId]);
    expect(fixed).toMatchObject({ content: "Fixed take", steps: [{ content: "Fixed take" }] });
    expect(fixed?.version).toBeGreaterThan(before);
});

test("deltas reach a socket whose live outline returned the chat's tag", async () => {
    const { model, project } = await setUp();
    const first = await start(project.id, model.id, "warm up");
    await settled(first.chatId, first.replyId);

    const url = new URL("/_rpc", server.url);
    url.protocol = "ws:";
    const BunWebSocket = WebSocket as unknown as new (url: URL, options: Bun.WebSocketOptions) => WebSocket;
    const socket = new BunWebSocket(url, { headers: { Cookie: owner.cookie, Origin: server.url.origin } });
    const deltas: ChatDelta[] = [];
    const results = new Map<number, ServerMessage>();
    socket.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        if (message.t === "push") deltas.push(decode(message.data) as ChatDelta);
        if (message.t === "result") results.set(message.id, message);
    });
    await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
    socket.send(
        JSON.stringify({
            t: "call",
            id: 1,
            key: "chat.chats.outline",
            input: encode({ id: first.chatId }),
            live: true,
        }),
    );
    await waitFor(
        async () => results.get(1),
        (result) => result !== undefined,
    );

    provider.scripts.push({ content: ["a", "b", "c"], delayMs: 60 });
    const next = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: first.chatId,
        parentId: first.replyId,
        content: "stream it",
    });
    await settled(first.chatId, next.replyId);
    await waitFor(
        async () => deltas.length,
        () => deltas.map((delta) => (delta.kind === "text" ? delta.text : "")).join("") === "abc",
    );
    // Each delta says where it goes, so a page can tell it missed one.
    let expected = 0;
    for (const delta of deltas) {
        if (delta.kind !== "text") continue;
        expect(delta).toMatchObject({ id: next.replyId, round: 0, field: "content", offset: expected });
        expected += delta.text.length;
    }
    socket.close();
});

test("stopping keeps the text so far; a provider's error is the reply's", async () => {
    const { model, project } = await setUp();
    provider.scripts.push({ content: ["one ", "two ", "three ", "four ", "five ", "six ", "seven"], delayMs: 400 });
    const { chatId, replyId } = await start(project.id, model.id, "count");
    // Saved about every second while it streams: the first save holds some text.
    await waitFor(
        () => bodies(chatId, [replyId]),
        ([body]) => (body?.steps[0]?.content ?? "") !== "",
    );
    await ok(owner, "chat.chats.stop", { id: chatId, replyId });
    const stopped = await settled(chatId, replyId);
    expect(stopped.status).toBe("stopped");
    expect(stopped.content.startsWith("one ")).toBe(true);
    expect(stopped.content).not.toBe("one two three four five");

    provider.scripts.push({ error: { status: 429, message: "Slow down" } });
    const failed = await ok<{ replyId: string }>(owner, "chat.chats.regenerate", { id: chatId, replyId });
    const body = await settled(chatId, failed.replyId);
    expect(body).toMatchObject({ status: "error", error: "The provider answered 429: Slow down" });
});

test("a round keeps how its stream ended; a stream cut partway is an error that keeps its text", async () => {
    const { model, project } = await setUp();
    const { chatId, replyId } = await start(project.id, model.id, "hello");
    const whole = await settled(chatId, replyId);
    expect(whole.status).toBe("done");
    expect(whole.steps[0]?.end).toMatchObject({ reason: "stop", done: true });
    expect(whole.steps[0]?.end?.chunks).toBeGreaterThan(2);

    // The token limit: done, its reason kept for the page's note.
    provider.scripts.push({ content: ["Once upon a"], finish: "length" });
    const long = await ok<{ replyId: string }>(owner, "chat.chats.regenerate", { id: chatId, replyId });
    const limited = await settled(chatId, long.replyId);
    expect(limited.status).toBe("done");
    expect(limited.steps[0]?.end).toMatchObject({ reason: "length", done: true });

    // The connection closes after some text, with no finish reason nor [DONE].
    provider.scripts.push({ reasoning: ["Thinking..."], content: ["Half of the ", "answer"], cut: true });
    const cut = await ok<{ replyId: string }>(owner, "chat.chats.regenerate", { id: chatId, replyId });
    const broken = await settled(chatId, cut.replyId);
    expect(broken).toMatchObject({
        status: "error",
        error: "The connection ended before the reply finished",
        content: "Half of the answer",
    });
    expect(broken.steps[0]?.end).toMatchObject({ reason: null, done: false, chunks: 3 });
});

test("tools: offered as the project sets them, run as the user, results sent back", async () => {
    const { model, project } = await setUp({ tools: true });
    await ok(owner, "chat.projects.update", { id: project.id, tools: { list_directory: "on" } });
    provider.scripts.push(
        { reasoning: ["I should look."], calls: [{ name: "list_directory", arguments: '{"path":"/"}' }] },
        { reasoning: ["Nothing there."], content: ["You have no spaces."] },
    );
    const { chatId, replyId } = await start(project.id, model.id, "What spaces do I have?");
    const reply = await settled(chatId, replyId);
    expect(reply.status).toBe("done");
    expect(reply.steps).toHaveLength(2);
    expect(reply.steps[0]).toMatchObject({
        reasoning: "I should look.",
        calls: [{ id: "call_0", name: "list_directory", approval: "auto", result: { isError: false } }],
    });
    expect(reply.content).toBe("You have no spaces.");

    const [firstRound, secondRound] = provider.requests.slice(-2);
    expect((firstRound?.tools as { function: { name: string } }[]).map((tool) => tool.function.name)).toEqual([
        "list_directory",
    ]);
    // The second round carries the call and its result, in order (no reasoning: the flag is off).
    expect((secondRound?.messages as unknown[]).slice(2)).toEqual([
        {
            role: "assistant",
            content: "",
            tool_calls: [
                { id: "call_0", type: "function", function: { name: "list_directory", arguments: '{"path":"/"}' } },
            ],
        },
        { role: "tool", tool_call_id: "call_0", content: reply.steps[0]?.calls[0]?.result?.text },
    ]);

    // A model without tool support gets none, whatever the project says.
    await ok(owner, "chat.models.update", { id: model.id, tools: false });
    const plain = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: chatId,
        parentId: replyId,
        content: "again",
    });
    await settled(chatId, plain.replyId);
    expect(provider.requests.at(-1)?.tools).toBeUndefined();
});

test("a tool set to ask pauses the turn until the user answers", async () => {
    const { model, project } = await setUp({ tools: true });
    await ok(owner, "chat.projects.update", { id: project.id, tools: { list_directory: "on", write_file: "ask" } });
    provider.scripts.push(
        { calls: [{ name: "write_file", arguments: '{"path":"/Nowhere/Note.md","content":"Hi"}' }] },
        { content: ["Understood, I will not write it."] },
    );
    const { chatId, replyId } = await start(project.id, model.id, "Write a note");
    const waiting = await settled(chatId, replyId);
    expect(waiting.status).toBe("awaiting_approval");
    expect(waiting.steps[0]?.calls[0]).toMatchObject({ name: "write_file", approval: "pending", result: null });
    // Nothing else may be sent meanwhile.
    expect((await refused(owner, "chat.chats.regenerate", { id: chatId, replyId })).code).toBe("CONFLICT");

    await ok(owner, "chat.chats.answer", { id: chatId, replyId, callId: "call_0", allow: false });
    const done = await waitFor(
        () => bodies(chatId, [replyId]),
        ([body]) => body?.status === "done",
    );
    expect(done[0]?.steps[0]?.calls[0]).toMatchObject({
        approval: "refused",
        result: { text: "The user refused this call.", isError: true },
    });
    expect(done[0]?.content).toBe("Understood, I will not write it.");
    expect(
        (await refused(owner, "chat.chats.answer", { id: chatId, replyId, callId: "call_0", allow: true })).code,
    ).toBe("CONFLICT");
});

test("reasoning goes back, verbatim and per round, only to models that want it", async () => {
    const { model, project } = await setUp({ sendReasoning: true });
    provider.scripts.push({ reasoning: ["Deep ", "thought"], content: ["Answer"] });
    const { chatId, replyId } = await start(project.id, model.id, "Q1");
    await settled(chatId, replyId);
    const next = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: chatId,
        parentId: replyId,
        content: "Q2",
    });
    await settled(chatId, next.replyId);
    expect(provider.requests.at(-1)?.messages).toContainEqual({
        role: "assistant",
        content: "Answer",
        reasoning_content: "Deep thought",
    });
});

test("titles come from the title model, unless the chat was named by hand", async () => {
    const { model, project } = await setUp();
    await ok(owner, "chat.updateSettings", { titleModelId: model.id, titlePrompt: "Title it." });
    provider.scripts.push({ content: ["Hello back"] }, { content: ['"Greetings Exchanged."\nextra'] });
    const { chatId, replyId } = await start(project.id, model.id, "Hello");
    await settled(chatId, replyId);
    const titled = await waitFor(
        () => outline(chatId),
        (value) => value.chat.title === "Greetings Exchanged",
    );
    expect(titled.chat.titleSet).toBe(false);
    expect(provider.requests.at(-1)?.messages).toEqual([
        { role: "system", content: "Title it." },
        { role: "user", content: "User:\nHello\n\nAssistant:\nHello back" },
    ]);

    await ok(owner, "chat.chats.update", { id: chatId, title: "Mine" });
    expect((await outline(chatId)).chat).toMatchObject({ title: "Mine", titleSet: true });
    await ok(owner, "chat.updateSettings", { titleModelId: null });
});

test("a linked note is the prompt while it can be read; the text stands in otherwise", async () => {
    const { model, project } = await setUp();
    const space = await ok<{ id: string }>(owner, "spaces.create", {
        name: `Characters ${crypto.randomUUID().slice(0, 4)}`,
    });
    const note = await ok<{ id: string }>(owner, "notes.create", {
        spaceId: space.id,
        fields: {
            title: "Selene",
            body: "You are Selene.\n\n```vars\nAge = 20 + 7\n```\n\nAge: `= Age`",
            parentId: null,
            tags: [],
            properties: [],
            visibility: "private",
            sharedWith: [],
        },
    });
    await ok(owner, "chat.projects.update", { id: project.id, noteId: note.id });
    const { chatId, replyId } = await start(project.id, model.id, "Hi");
    await settled(chatId, replyId);
    const system = (provider.requests.at(-1)?.messages as { role: string; content: string }[])[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain("You are Selene.");
    expect(system?.content).toContain("Age: 27");
    expect((await outline(chatId)).promptNote).toBe("used");

    // Gone (in the trash): the project's text again.
    await ok(owner, "notes.remove", { noteId: note.id });
    const next = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: chatId,
        parentId: replyId,
        content: "Still?",
    });
    await settled(chatId, next.replyId);
    expect((provider.requests.at(-1)?.messages as { content: string }[])[0]?.content).toBe("You are Oriane.");
    expect((await outline(chatId)).promptNote).toBe("missing");
});

test("a removed model or provider keeps its chats readable, and sending asks for another model", async () => {
    const { provider: added, model, project } = await setUp();
    const { chatId, replyId } = await start(project.id, model.id, "before");
    await settled(chatId, replyId);
    await ok(owner, "chat.models.remove", { id: model.id });
    const setup = await ok<ChatSetup>(owner, "chat.setup");
    expect(setup.models.find((each) => each.id === model.id)?.active).toBe(false);
    expect((await outline(chatId)).messages).toHaveLength(2);
    expect((await refused(owner, "chat.chats.send", { id: chatId, parentId: replyId, content: "after" })).code).toBe(
        "CONFLICT",
    );

    // Another model, picked at the send.
    const other = await ok<ChatModel>(owner, "chat.models.add", { providerId: added.id, model: "fake/model-b" });
    const sent = await ok<{ replyId: string }>(owner, "chat.chats.send", {
        id: chatId,
        parentId: replyId,
        content: "after",
        modelId: other.id,
    });
    expect((await settled(chatId, sent.replyId)).status).toBe("done");
    expect(provider.requests.at(-1)?.model).toBe("fake/model-b");

    // Removing the provider deletes its key; its models go inactive.
    await ok(owner, "chat.providers.remove", { id: added.id });
    const [row] = await database.db<{ cipher: Uint8Array | null }[]>`
        select key_cipher as cipher from chat_providers where id = ${added.id}`;
    expect(row?.cipher).toBeNull();
    const after = await ok<ChatSetup>(owner, "chat.setup");
    expect(after.models.find((each) => each.id === other.id)?.active).toBe(false);
    expect(after.providers.find((each) => each.id === added.id)?.removed).toBe(true);
    expect((await outline(chatId)).messages).toHaveLength(4);
});

test("export: the branch shown as JSONL, as the model was sent it", async () => {
    const { model, project } = await setUp();
    provider.scripts.push({ reasoning: ["Hmm"], content: ["Hi!"] });
    const { chatId, replyId } = await start(project.id, model.id, "Hello");
    await settled(chatId, replyId);
    const exported = await ok<{ name: string; text: string }>(owner, "chat.chats.export", { id: chatId });
    expect(exported.name).toBe("Hello.jsonl");
    const lines = exported.text
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines[0]).toEqual({ role: "system", content: "You are Oriane." });
    expect(lines[1]).toMatchObject({ role: "user", content: "Hello" });
    expect(lines[2]).toMatchObject({
        role: "assistant",
        content: "Hi!",
        reasoning_content: "Hmm",
        model: "fake/model-a",
        usage: { promptTokens: 10, completionTokens: 5 },
    });
});

test("deleting a project takes its chats; the confirmation counts them", async () => {
    const { model, project } = await setUp();
    const { chatId, replyId } = await start(project.id, model.id, "bye");
    await settled(chatId, replyId);
    expect(await ok(owner, "chat.projects.deletion", { id: project.id })).toEqual({ chats: 1 });
    expect((await refused(other, "chat.projects.remove", { id: project.id })).code).toBe("NOT_FOUND");
    await ok(owner, "chat.projects.remove", { id: project.id });
    expect((await refused(owner, "chat.chats.outline", { id: chatId })).code).toBe("NOT_FOUND");
});
