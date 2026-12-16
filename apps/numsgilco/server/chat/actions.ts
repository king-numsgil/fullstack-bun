// What the chat procedures do, over the store and the runtime: thin procedure files call these.
// A provider's refusal becomes INVALID_INPUT, carrying its message for the page.
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { renderMarkdown } from "../markdown.ts";
import { notes } from "../notes.ts";
import { notesVisibleTo } from "../policies.ts";
import { ulidSchema } from "../ulid.ts";
import { paramsSchema } from "./params.ts";
import { normalizeBaseUrl, PRESET_IDS, PRESETS, ProviderError, type PresetId } from "./provider.ts";
import { fallbackTitle, projectPrompt, wireMessages } from "./runtime.ts";
import { keyHint } from "./secrets.ts";
import type { ChatServices } from "./services.ts";
import { chatStore } from "./store.ts";
import type {
    ChatModel,
    ChatOutline,
    ChatProject,
    ChatProvider,
    ChatSettings,
    ChatSummary,
    MessageBody,
} from "./types.ts";

export { ulidSchema };
export const nameSchema = z.string().trim().min(1).max(200);
export const keySchema = z.string().trim().min(1).max(1000);
export const contentSchema = z
    .string()
    .max(1_000_000)
    .refine((text) => text.trim() !== "", "Write something first");
export const toolsSchema = z.record(z.string().max(128), z.enum(["on", "ask"]));
export { paramsSchema };

/** A provider's refusal, for the page. */
async function asInput<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (error) {
        if (error instanceof ProviderError) throw new RpcError("INVALID_INPUT", error.message);
        throw error;
    }
}

/** Everything the chat's settings and pickers need, in one answer. */
export interface ChatSetup {
    providers: ChatProvider[];
    models: ChatModel[];
    settings: ChatSettings;
    presets: { id: PresetId; name: string; baseUrl: string }[];
    /** The tools a project may turn on: the app's own MCP tools. */
    tools: { name: string; description: string; readOnly: boolean }[];
    /** Whether the server can keep provider keys (CHAT_SECRET is set). */
    canStoreKeys: boolean;
}

/** A project for its page: its linked note named, or "missing" when it cannot be read. */
export type ProjectDetail = ChatProject & {
    note: { id: string; title: string; spaceId: string; spaceName: string } | "missing" | null;
};

/** A note offered as a project's prompt. */
export interface PromptNoteChoice {
    id: string;
    title: string;
    spaceId: string;
    spaceName: string;
}

/** At most this many notes offered at once. */
const PROMPT_NOTES = 20;

/** The sidebar: projects, and every chat by last change. */
export interface ChatSidebar {
    projects: { id: string; name: string }[];
    chats: ChatSummary[];
}

/** What an export line is: a message as the model was sent it, and what made a reply. */
type ExportLine = Record<string, unknown>;

export const chatActions = {
    async setup(db: SQL, chats: ChatServices, user: SessionUser): Promise<ChatSetup> {
        return {
            providers: await chatStore.providers(db, user.id),
            models: await chatStore.models(db, user.id),
            settings: await chatStore.settings(db, user.id),
            presets: PRESET_IDS.map((id) => ({ id, ...PRESETS[id] })),
            tools: chats.tools,
            canStoreKeys: chats.secrets !== null,
        };
    },

    async sidebar(db: SQL, user: SessionUser): Promise<ChatSidebar> {
        const projects = await chatStore.projects(db, user.id);
        return {
            projects: projects.map((project) => ({ id: project.id, name: project.name })),
            chats: await chatStore.chats(db, user.id),
        };
    },

    /** A project, with its linked note's title and space when the user can read it. */
    async project(db: SQL, user: SessionUser, id: string): Promise<ProjectDetail> {
        const project = await chatStore.project(db, user.id, id);
        if (!project.noteId) return { ...project, note: null };
        try {
            const source = await notes.source(db, user, project.noteId);
            const [space] = await db<{ name: string }[]>`select name from spaces where id = ${source.spaceId}`;
            return {
                ...project,
                note: { id: source.id, title: source.title, spaceId: source.spaceId, spaceName: space?.name ?? "" },
            };
        } catch (error) {
            if (error instanceof RpcError) return { ...project, note: "missing" };
            throw error;
        }
    },

    /**
     * Notes a project's prompt can be: the ones the user may read, most recently changed first,
     * or, given text, those whose title holds it (exact, then starting with it, then shortest).
     */
    async promptNotes(db: SQL, user: SessionUser, text: string): Promise<PromptNoteChoice[]> {
        const wanted = text.trim();
        if (wanted === "") {
            return [
                ...(await db<PromptNoteChoice[]>`
                    select notes.id, notes.title, notes.space_id as "spaceId", spaces.name as "spaceName"
                    from notes join spaces on spaces.id = notes.space_id
                    where ${notesVisibleTo(db, user)}
                    order by notes.updated_at desc limit ${PROMPT_NOTES}`),
            ];
        }
        const pattern = `%${wanted.replace(/[\\%_]/g, "\\$&")}%`;
        return [
            ...(await db<PromptNoteChoice[]>`
                select notes.id, notes.title, notes.space_id as "spaceId", spaces.name as "spaceName"
                from notes join spaces on spaces.id = notes.space_id
                where notes.title ilike ${pattern} and ${notesVisibleTo(db, user)}
                order by lower(notes.title) = lower(${wanted}) desc,
                    notes.title ilike ${`${wanted.replace(/[\\%_]/g, "\\$&")}%`} desc,
                    length(notes.title), notes.title
                limit ${PROMPT_NOTES}`),
        ];
    },

    // ----- Providers -----

    /** A provider from a preset or an address, kept once its key lists its models. */
    async addProvider(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        input: { preset: PresetId | null; name?: string | undefined; baseUrl?: string | undefined; key: string },
    ): Promise<ChatProvider> {
        return asInput(async () => {
            if (!chats.secrets) throw new ProviderError("The server has no CHAT_SECRET: it cannot keep provider keys");
            const preset = input.preset ? PRESETS[input.preset] : null;
            const baseUrl = normalizeBaseUrl(preset?.baseUrl ?? input.baseUrl ?? "");
            const name = input.name?.trim() || preset?.name || new URL(baseUrl).host;
            // The key works, or nothing is kept.
            await chats.client.models({ baseUrl, key: input.key });
            return chatStore.addProvider(db, user.id, {
                name,
                preset: input.preset,
                baseUrl,
                keyCipher: await chats.secrets.seal(input.key),
                keyHint: keyHint(input.key),
            });
        });
    },

    async updateProvider(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        id: string,
        change: { name?: string | undefined; key?: string | undefined },
    ): Promise<ChatProvider> {
        return asInput(async () => {
            const provider = await chatStore.provider(db, user.id, id);
            let sealed: { keyCipher?: Uint8Array; keyHint?: string } = {};
            if (change.key) {
                if (!chats.secrets) throw new ProviderError("The server has no CHAT_SECRET");
                await chats.client.models({ baseUrl: provider.baseUrl, key: change.key });
                sealed = { keyCipher: await chats.secrets.seal(change.key), keyHint: keyHint(change.key) };
                chats.forgetModels(id);
            }
            return chatStore.updateProvider(db, user.id, id, { name: change.name, ...sealed });
        });
    },

    async removeProvider(db: SQL, chats: ChatServices, user: SessionUser, id: string): Promise<void> {
        await chatStore.removeProvider(db, user.id, id);
        chats.forgetModels(id);
    },

    /** The provider's list, for the Add model dropdown, with which ones are added already. */
    async listed(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        providerId: string,
    ): Promise<{ id: string; added: boolean }[]> {
        return asInput(async () => {
            const ids = await chats.listModels(user.id, providerId);
            const added = new Set(
                (await chatStore.models(db, user.id))
                    .filter((model) => model.providerId === providerId && model.active)
                    .map((model) => model.model),
            );
            return ids.map((id) => ({ id, added: added.has(id) }));
        });
    },

    // ----- Chats -----

    /** The chat and its outline; whether the project's note is the prompt now. */
    async outline(db: SQL, user: SessionUser, chatId: string): Promise<ChatOutline & { promptNote: PromptNote }> {
        const chat = await chatStore.chat(db, user.id, chatId);
        const project = await chatStore.project(db, user.id, chat.projectId);
        return {
            chat,
            messages: await chatStore.outline(db, chatId),
            promptNote: await promptNote(db, user, project.noteId),
        };
    },

    /** Messages' bodies, a done reply's last round as HTML. */
    async messages(db: SQL, user: SessionUser, chatId: string, ids: string[]): Promise<MessageBody[]> {
        await chatStore.chat(db, user.id, chatId);
        const rows = await chatStore.bodies(db, chatId, ids);
        return rows.map(({ chatId: _chatId, ...row }) => ({
            ...row,
            html:
                row.role === "assistant" && row.status !== "streaming" && row.content !== ""
                    ? renderMarkdown(row.content, () => null)
                    : "",
        }));
    },

    /** A new chat in a project, with its first message: the chat's id once its reply started. */
    async start(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        input: { projectId: string; modelId: string; content: string },
    ): Promise<{ chatId: string; messageId: string; replyId: string }> {
        const model = await chatStore.model(db, user.id, input.modelId);
        if (!model.active) throw new RpcError("CONFLICT", `${model.name} is no longer active: pick another model`);
        const chat = await chatStore.addChat(db, user.id, input.projectId, input.modelId);
        await chatStore.updateChat(db, user.id, chat.id, { title: fallbackTitle(input.content) });
        const messageId = await chatStore.addUserMessage(db, chat.id, null, input.content);
        const replyId = await chats.runtime.reply(user, chat.id, messageId);
        return { chatId: chat.id, messageId, replyId };
    },

    /**
     * A message under `parentId` (the leaf shown, or null at the top), then its reply. With
     * `modelId`, the chat moves to that model first (the old one is no longer active).
     */
    async send(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        input: { chatId: string; parentId: string | null; content: string; modelId?: string | undefined },
    ): Promise<{ messageId: string; replyId: string }> {
        await switchModel(db, user, input.chatId, input.modelId);
        await requireActiveModel(db, user, input.chatId);
        if (input.parentId) {
            const parent = await chatStore.message(db, input.chatId, input.parentId);
            if (parent.role !== "assistant" || parent.status === "streaming" || parent.status === "awaiting_approval") {
                throw new RpcError("CONFLICT", "Wait for the reply to finish, or stop it");
            }
        }
        const messageId = await chatStore.addUserMessage(db, input.chatId, input.parentId, input.content);
        const replyId = await chats.runtime.reply(user, input.chatId, messageId);
        return { messageId, replyId };
    },

    /** Your message, changed: a sibling of it with the new text, then its reply. */
    async resend(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        input: { chatId: string; messageId: string; content: string; modelId?: string | undefined },
    ): Promise<{ messageId: string; replyId: string }> {
        await switchModel(db, user, input.chatId, input.modelId);
        await requireActiveModel(db, user, input.chatId);
        const original = await chatStore.message(db, input.chatId, input.messageId);
        if (original.role !== "user") throw new RpcError("INVALID_INPUT", "Only your own messages are sent again");
        const messageId = await chatStore.addUserMessage(db, input.chatId, original.parentId, input.content);
        const replyId = await chats.runtime.reply(user, input.chatId, messageId);
        return { messageId, replyId };
    },

    /** Another reply beside `replyId`, to the same message. */
    async regenerate(
        db: SQL,
        chats: ChatServices,
        user: SessionUser,
        input: { chatId: string; replyId: string; modelId?: string | undefined },
    ): Promise<{ replyId: string }> {
        await switchModel(db, user, input.chatId, input.modelId);
        const reply = await chatStore.message(db, input.chatId, input.replyId);
        if (reply.role !== "assistant" || !reply.parentId) throw new RpcError("INVALID_INPUT", "Not a reply");
        if (reply.status === "streaming" || reply.status === "awaiting_approval") {
            throw new RpcError("CONFLICT", "Wait for the reply to finish, or stop it");
        }
        return { replyId: await chats.runtime.reply(user, input.chatId, reply.parentId) };
    },

    /** Shows the branch through `messageId`: its latest descendant becomes the leaf. */
    async select(db: SQL, user: SessionUser, chatId: string, messageId: string): Promise<void> {
        await chatStore.chat(db, user.id, chatId);
        await chatStore.message(db, chatId, messageId);
        const leaf = await chatStore.latestLeaf(db, chatId, messageId);
        await chatStore.updateChat(db, user.id, chatId, { currentLeaf: leaf });
    },

    /** The chat's branch shown, as JSONL: the system prompt, then each message as sent. */
    async exportChat(db: SQL, user: SessionUser, chatId: string): Promise<{ name: string; text: string }> {
        const chat = await chatStore.chat(db, user.id, chatId);
        const project = await chatStore.project(db, user.id, chat.projectId);
        const models = new Map((await chatStore.models(db, user.id)).map((model) => [model.id, model]));
        const path = chat.currentLeaf ? await chatStore.path(db, chatId, chat.currentLeaf) : [];
        const system = await projectPrompt(db, user, project);
        const lines: ExportLine[] = system.trim() ? [{ role: "system", content: system }] : [];
        for (const message of path) {
            const model = message.modelId ? models.get(message.modelId) : undefined;
            const meta = {
                created_at: message.createdAt.toISOString(),
                ...(model ? { model: model.model, provider: model.providerName } : {}),
                ...(message.params ? { params: message.params } : {}),
                ...(message.usage ? { usage: message.usage } : {}),
            };
            // Unfolded as sent, reasoning always kept (an export is for reading it back).
            const sent = wireMessages("", [message], [], {
                ...(model ?? PLACEHOLDER_MODEL),
                sendReasoning: true,
                vision: false,
            });
            sent.forEach((line, n) => lines.push(n === sent.length - 1 ? { ...line, ...meta } : { ...line }));
        }
        const name = (chat.title || "chat").replace(/[\\/:*?"<>|]+/g, " ").trim() || "chat";
        return { name: `${name}.jsonl`, text: lines.map((line) => JSON.stringify(line)).join("\n") + "\n" };
    },
};

/** For a message whose model is gone from the list (never: models are only made inactive). */
const PLACEHOLDER_MODEL: ChatModel = {
    id: "",
    providerId: "",
    providerName: "",
    model: "",
    name: "",
    params: {},
    vision: false,
    tools: false,
    sendReasoning: false,
    active: false,
};

/** "used": the note is the prompt; "missing": linked but unreadable (the text stands in); null: no note. */
export type PromptNote = "used" | "missing" | null;

async function promptNote(db: SQL, user: SessionUser, noteId: string | null): Promise<PromptNote> {
    if (!noteId) return null;
    try {
        await notes.source(db, user, noteId);
        return "used";
    } catch (error) {
        if (error instanceof RpcError) return "missing";
        throw error;
    }
}

/** Refuses a send before anything is written, when the chat's model is no longer active. */
async function requireActiveModel(db: SQL, user: SessionUser, chatId: string): Promise<void> {
    const chat = await chatStore.chat(db, user.id, chatId);
    const model = await chatStore.model(db, user.id, chat.modelId);
    if (!model.active) throw new RpcError("CONFLICT", `${model.name} is no longer active: pick another model`);
}

/** Moves the chat to another model before a send, when one is given. */
async function switchModel(db: SQL, user: SessionUser, chatId: string, modelId: string | undefined): Promise<void> {
    if (!modelId) return;
    const model = await chatStore.model(db, user.id, modelId);
    if (!model.active) throw new RpcError("CONFLICT", `${model.name} is no longer active: pick another model`);
    await chatStore.updateChat(db, user.id, chatId, { modelId });
}
