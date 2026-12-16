// The chat's rows. Everything is its user's own: every read and write names the user, and
// another user's row is NOT_FOUND. Helpers take the database first, so a caller can pass a
// transaction.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import { ulid } from "../ulid.ts";
import { readParams, type Params } from "./params.ts";
import type { PresetId, Usage } from "./provider.ts";
import type {
    Chat,
    ChatModel,
    ChatProject,
    ChatProvider,
    ChatSettings,
    ChatSummary,
    MessageBody,
    MessageOutline,
    MessageStatus,
    Round,
    ToolSetting,
} from "./types.ts";

/** jsonb as Bun sends it: text, cast (a bare `::jsonb` stores a JSON string). */
const json = (value: unknown) => JSON.stringify(value);

const PROVIDER = (db: SQL) => db`
    id, name, preset, base_url as "baseUrl", key_hint as "keyHint", removed_at is not null as removed,
    created_at as "createdAt"`;

const MODEL = (db: SQL) => db`
    m.id, m.provider_id as "providerId", p.name as "providerName", m.model, m.name, m.params,
    m.vision, m.tools, m.send_reasoning as "sendReasoning", m.active and p.removed_at is null as active`;

const PROJECT = (db: SQL) => db`
    id, name, system_prompt as "systemPrompt", note_id as "noteId", model_id as "modelId", params, tools,
    created_at as "createdAt", updated_at as "updatedAt"`;

const CHAT = (db: SQL) => db`
    id, project_id as "projectId", title, updated_at as "updatedAt", model_id as "modelId", params,
    title_set as "titleSet", current_leaf as "currentLeaf", created_at as "createdAt"`;

const OUTLINE = (db: SQL) => db`id, parent_id as "parentId", role, status, version`;

const BODY = (db: SQL) => db`
    id, parent_id as "parentId", role, status, version, content, steps, model_id as "modelId", params,
    usage, error, created_at as "createdAt", finished_at as "finishedAt"`;

/** A stored message as the job works on it. */
export interface StoredMessage extends Omit<MessageBody, "html"> {
    chatId: string;
}

/** A provider's row for the job: where to send, and the sealed key. */
export interface ProviderSecret {
    baseUrl: string;
    keyCipher: Uint8Array | null;
}

function project(row: ChatProject): ChatProject {
    return { ...row, params: readParams(row.params), tools: readTools(row.tools) };
}

function readTools(value: unknown): Record<string, ToolSetting> {
    const tools: Record<string, ToolSetting> = {};
    if (typeof value === "object" && value !== null) {
        for (const [name, setting] of Object.entries(value)) {
            if (setting === "on" || setting === "ask") tools[name] = setting;
        }
    }
    return tools;
}

export const chatStore = {
    // ----- Providers -----

    async providers(db: SQL, userId: number): Promise<ChatProvider[]> {
        return db<ChatProvider[]>`
            select ${PROVIDER(db)} from chat_providers where user_id = ${userId} order by removed_at nulls first, name`;
    },

    async provider(db: SQL, userId: number, id: string): Promise<ChatProvider> {
        const [row] = await db<ChatProvider[]>`
            select ${PROVIDER(db)} from chat_providers where id = ${id} and user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", "No such provider");
        return row;
    },

    async addProvider(
        db: SQL,
        userId: number,
        provider: { name: string; preset: PresetId | null; baseUrl: string; keyCipher: Uint8Array; keyHint: string },
    ): Promise<ChatProvider> {
        const id = ulid();
        await db`
            insert into chat_providers (id, user_id, name, preset, base_url, key_cipher, key_hint)
            values (${id}, ${userId}, ${provider.name}, ${provider.preset}, ${provider.baseUrl},
                ${provider.keyCipher}, ${provider.keyHint})`;
        return chatStore.provider(db, userId, id);
    },

    /** A new name or key for a provider still there. */
    async updateProvider(
        db: SQL,
        userId: number,
        id: string,
        change: { name?: string; keyCipher?: Uint8Array; keyHint?: string },
    ): Promise<ChatProvider> {
        const [row] = await db<{ id: string }[]>`
            update chat_providers set
                name = coalesce(${change.name ?? null}, name),
                key_cipher = coalesce(${change.keyCipher ?? null}::bytea, key_cipher),
                key_hint = coalesce(${change.keyHint ?? null}, key_hint)
            where id = ${id} and user_id = ${userId} and removed_at is null
            returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such provider");
        return chatStore.provider(db, userId, id);
    },

    /** Deletes its key and marks it removed: its models are then inactive, their chats readable. */
    async removeProvider(db: SQL, userId: number, id: string): Promise<void> {
        const [row] = await db<{ id: string }[]>`
            update chat_providers set key_cipher = null, removed_at = coalesce(removed_at, now())
            where id = ${id} and user_id = ${userId} returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such provider");
    },

    /** Where a provider is and its sealed key (null once removed). */
    async providerSecret(db: SQL, userId: number, id: string): Promise<ProviderSecret> {
        const [row] = await db<ProviderSecret[]>`
            select base_url as "baseUrl", key_cipher as "keyCipher" from chat_providers
            where id = ${id} and user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", "No such provider");
        return row;
    },

    // ----- Models -----

    /** The user's models, active ones first. */
    async models(db: SQL, userId: number): Promise<ChatModel[]> {
        const rows = await db<ChatModel[]>`
            select ${MODEL(db)} from chat_models m join chat_providers p on p.id = m.provider_id
            where m.user_id = ${userId}
            order by (m.active and p.removed_at is null) desc, p.name, m.name`;
        return rows.map((row) => ({ ...row, params: readParams(row.params) }));
    },

    async model(db: SQL, userId: number, id: string): Promise<ChatModel> {
        const [row] = await db<ChatModel[]>`
            select ${MODEL(db)} from chat_models m join chat_providers p on p.id = m.provider_id
            where m.id = ${id} and m.user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", "No such model");
        return { ...row, params: readParams(row.params) };
    },

    /** Adds a model of a provider still there; one added before and removed comes back active. */
    async addModel(
        db: SQL,
        userId: number,
        providerId: string,
        model: { model: string; name: string },
    ): Promise<ChatModel> {
        const provider = await chatStore.provider(db, userId, providerId);
        if (provider.removed) throw new RpcError("INVALID_INPUT", "That provider was removed");
        const [row] = await db<{ id: string }[]>`
            insert into chat_models (id, user_id, provider_id, model, name)
            values (${ulid()}, ${userId}, ${providerId}, ${model.model}, ${model.name})
            on conflict (provider_id, model) do update set active = true, name = excluded.name
            returning id`;
        if (!row) throw new RpcError("INTERNAL", "The model was not added");
        return chatStore.model(db, userId, row.id);
    },

    async updateModel(
        db: SQL,
        userId: number,
        id: string,
        change: { name?: string; params?: Params; vision?: boolean; tools?: boolean; sendReasoning?: boolean },
    ): Promise<ChatModel> {
        const [row] = await db<{ id: string }[]>`
            update chat_models set
                name = coalesce(${change.name ?? null}, name),
                params = coalesce(${change.params ? json(change.params) : null}::text::jsonb, params),
                vision = coalesce(${change.vision ?? null}, vision),
                tools = coalesce(${change.tools ?? null}, tools),
                send_reasoning = coalesce(${change.sendReasoning ?? null}, send_reasoning)
            where id = ${id} and user_id = ${userId}
            returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such model");
        return chatStore.model(db, userId, id);
    },

    /** Inactive, out of the pickers; its chats keep it. */
    async removeModel(db: SQL, userId: number, id: string): Promise<void> {
        const [row] = await db<{ id: string }[]>`
            update chat_models set active = false where id = ${id} and user_id = ${userId} returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such model");
    },

    // ----- Projects -----

    async projects(db: SQL, userId: number): Promise<ChatProject[]> {
        const rows = await db<ChatProject[]>`
            select ${PROJECT(db)} from chat_projects where user_id = ${userId} order by lower(name), id`;
        return rows.map(project);
    },

    async project(db: SQL, userId: number, id: string): Promise<ChatProject> {
        const [row] = await db<ChatProject[]>`
            select ${PROJECT(db)} from chat_projects where id = ${id} and user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", "No such project");
        return project(row);
    },

    async addProject(db: SQL, userId: number, name: string): Promise<ChatProject> {
        const id = ulid();
        await db`insert into chat_projects (id, user_id, name) values (${id}, ${userId}, ${name})`;
        return chatStore.project(db, userId, id);
    },

    async updateProject(
        db: SQL,
        userId: number,
        id: string,
        change: {
            name?: string;
            systemPrompt?: string;
            noteId?: string | null;
            modelId?: string | null;
            params?: Params;
            tools?: Record<string, ToolSetting>;
        },
    ): Promise<ChatProject> {
        if (change.modelId) await chatStore.model(db, userId, change.modelId);
        const [row] = await db<{ id: string }[]>`
            update chat_projects set
                name = coalesce(${change.name ?? null}, name),
                system_prompt = coalesce(${change.systemPrompt ?? null}, system_prompt),
                note_id = ${change.noteId === undefined ? db`note_id` : change.noteId},
                model_id = ${change.modelId === undefined ? db`model_id` : change.modelId},
                params = coalesce(${change.params ? json(change.params) : null}::text::jsonb, params),
                tools = coalesce(${change.tools ? json(change.tools) : null}::text::jsonb, tools),
                updated_at = now()
            where id = ${id} and user_id = ${userId}
            returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such project");
        return chatStore.project(db, userId, id);
    },

    /** How many chats deleting a project takes with it. */
    async projectChats(db: SQL, userId: number, id: string): Promise<number> {
        await chatStore.project(db, userId, id);
        const [row] = await db<{ count: number }[]>`
            select count(*)::int as count from chats where project_id = ${id} and user_id = ${userId}`;
        return row?.count ?? 0;
    },

    /** Deletes the project and its chats. */
    async removeProject(db: SQL, userId: number, id: string): Promise<string[]> {
        const chats = await db<{ id: string }[]>`select id from chats where project_id = ${id} and user_id = ${userId}`;
        const [row] = await db<{ id: string }[]>`
            delete from chat_projects where id = ${id} and user_id = ${userId} returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such project");
        return chats.map((chat) => chat.id);
    },

    // ----- Chats -----

    async chats(db: SQL, userId: number): Promise<ChatSummary[]> {
        return db<ChatSummary[]>`
            select id, project_id as "projectId", title, updated_at as "updatedAt"
            from chats where user_id = ${userId} order by updated_at desc, id desc`;
    },

    async chat(db: SQL, userId: number, id: string): Promise<Chat> {
        const [row] = await db<Chat[]>`select ${CHAT(db)} from chats where id = ${id} and user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", "No such chat");
        return { ...row, params: readParams(row.params) };
    },

    async addChat(db: SQL, userId: number, projectId: string, modelId: string): Promise<Chat> {
        await chatStore.project(db, userId, projectId);
        await chatStore.model(db, userId, modelId);
        const id = ulid();
        await db`
            insert into chats (id, user_id, project_id, model_id)
            values (${id}, ${userId}, ${projectId}, ${modelId})`;
        return chatStore.chat(db, userId, id);
    },

    async updateChat(
        db: SQL,
        userId: number,
        id: string,
        change: { title?: string; titleSet?: boolean; modelId?: string; params?: Params; currentLeaf?: string },
    ): Promise<Chat> {
        if (change.modelId) await chatStore.model(db, userId, change.modelId);
        const [row] = await db<{ id: string }[]>`
            update chats set
                title = coalesce(${change.title ?? null}, title),
                title_set = coalesce(${change.titleSet ?? null}, title_set),
                model_id = coalesce(${change.modelId ?? null}, model_id),
                params = coalesce(${change.params ? json(change.params) : null}::text::jsonb, params),
                current_leaf = coalesce(${change.currentLeaf ?? null}, current_leaf),
                updated_at = now()
            where id = ${id} and user_id = ${userId}
            returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such chat");
        return chatStore.chat(db, userId, id);
    },

    /** A title the model made, unless the user named the chat meanwhile. */
    async setGeneratedTitle(db: SQL, id: string, title: string): Promise<boolean> {
        const rows = await db<{ id: string }[]>`
            update chats set title = ${title} where id = ${id} and not title_set returning id`;
        return rows.length > 0;
    },

    async removeChat(db: SQL, userId: number, id: string): Promise<void> {
        const [row] = await db<
            { id: string }[]
        >`delete from chats where id = ${id} and user_id = ${userId} returning id`;
        if (!row) throw new RpcError("NOT_FOUND", "No such chat");
    },

    // ----- Messages -----

    async outline(db: SQL, chatId: string): Promise<MessageOutline[]> {
        return db<MessageOutline[]>`
            select ${OUTLINE(db)} from chat_messages where chat_id = ${chatId} order by id`;
    },

    /** Messages of a chat, by id (those not in it are left out). */
    async bodies(db: SQL, chatId: string, ids: string[]): Promise<StoredMessage[]> {
        if (ids.length === 0) return [];
        const rows = await db<Omit<StoredMessage, "chatId">[]>`
            select ${BODY(db)} from chat_messages where chat_id = ${chatId} and id in ${db(ids)}`;
        return rows.map((row) => ({ ...row, chatId, params: row.params ? readParams(row.params) : null }));
    },

    async message(db: SQL, chatId: string, id: string): Promise<StoredMessage> {
        const [row] = await chatStore.bodies(db, chatId, [id]);
        if (!row) throw new RpcError("NOT_FOUND", "No such message");
        return row;
    },

    /** The path from the first message to `leafId`, in order. */
    async path(db: SQL, chatId: string, leafId: string): Promise<StoredMessage[]> {
        const rows = await db<{ id: string }[]>`
            with recursive up as (
                select id, parent_id, 0 as depth from chat_messages where id = ${leafId} and chat_id = ${chatId}
                union all
                select m.id, m.parent_id, up.depth + 1 from chat_messages m join up on m.id = up.parent_id
            )
            select id from up order by depth desc`;
        const ids = rows.map((row) => row.id);
        const byId = new Map((await chatStore.bodies(db, chatId, ids)).map((message) => [message.id, message]));
        return ids.flatMap((id) => byId.get(id) ?? []);
    },

    async addUserMessage(db: SQL, chatId: string, parentId: string | null, content: string): Promise<string> {
        const id = ulid();
        await db`
            insert into chat_messages (id, chat_id, parent_id, role, content)
            values (${id}, ${chatId}, ${parentId}, 'user', ${content})`;
        return id;
    },

    /** A reply about to stream, under `parentId` (a user's message). */
    async addReply(db: SQL, chatId: string, parentId: string, modelId: string, params: Params): Promise<string> {
        const id = ulid();
        await db`
            insert into chat_messages (id, chat_id, parent_id, role, model_id, params, status, steps)
            values (${id}, ${chatId}, ${parentId}, 'assistant', ${modelId}, ${json(params)}::text::jsonb,
                'streaming', '[]')`;
        return id;
    },

    /** Saves a reply's progress; the content is its last round's text. */
    async saveReply(
        db: SQL,
        id: string,
        reply: { steps: Round[]; status: MessageStatus; usage?: Usage | null; error?: string | null },
    ): Promise<void> {
        const content = reply.steps.at(-1)?.content ?? "";
        const finished = reply.status !== "streaming" && reply.status !== "awaiting_approval";
        await db`
            update chat_messages set
                steps = ${json(reply.steps)}::text::jsonb,
                content = ${content},
                status = ${reply.status},
                usage = coalesce(${reply.usage ? json(reply.usage) : null}::text::jsonb, usage),
                error = ${reply.error ?? null},
                finished_at = ${finished ? db`now()` : db`finished_at`},
                version = version + 1
            where id = ${id}`;
    },

    /** The user's message's text, or a reply's last round's, changed in place. */
    async editContent(db: SQL, chatId: string, id: string, content: string): Promise<void> {
        const message = await chatStore.message(db, chatId, id);
        if (message.status === "streaming" || message.status === "awaiting_approval") {
            throw new RpcError("CONFLICT", "Wait for the reply to finish, or stop it");
        }
        const steps =
            message.role === "assistant"
                ? message.steps.length === 0
                    ? [{ reasoning: "", content, calls: [] }]
                    : message.steps.map((round, n) => (n === message.steps.length - 1 ? { ...round, content } : round))
                : [];
        await db`
            update chat_messages set content = ${content}, steps = ${json(steps)}::text::jsonb,
                version = version + 1
            where id = ${id}`;
    },

    /** Replies a previous process left streaming: they stop, keeping their text. */
    async stopLeftovers(db: SQL): Promise<{ id: string; chatId: string }[]> {
        return db<{ id: string; chatId: string }[]>`
            update chat_messages set status = 'stopped', finished_at = now(), version = version + 1
            where status = 'streaming' returning id, chat_id as "chatId"`;
    },

    /** The deepest message under `id`, following the latest child at each step. */
    async latestLeaf(db: SQL, chatId: string, id: string): Promise<string> {
        const [row] = await db<{ id: string }[]>`
            with recursive down as (
                select id, 0 as depth from chat_messages where id = ${id} and chat_id = ${chatId}
                union all
                select (select c.id from chat_messages c where c.parent_id = down.id order by c.id desc limit 1),
                    down.depth + 1
                from down where down.id is not null
            )
            select id from down where id is not null order by depth desc limit 1`;
        return row?.id ?? id;
    },

    // ----- Settings -----

    async settings(db: SQL, userId: number): Promise<ChatSettings> {
        const [row] = await db<ChatSettings[]>`
            select title_model_id as "titleModelId", title_prompt as "titlePrompt"
            from chat_settings where user_id = ${userId}`;
        return row ?? { titleModelId: null, titlePrompt: "" };
    },

    async updateSettings(db: SQL, userId: number, change: Partial<ChatSettings>): Promise<ChatSettings> {
        if (change.titleModelId) await chatStore.model(db, userId, change.titleModelId);
        const current = await chatStore.settings(db, userId);
        const next = { ...current, ...change };
        await db`
            insert into chat_settings (user_id, title_model_id, title_prompt)
            values (${userId}, ${next.titleModelId}, ${next.titlePrompt})
            on conflict (user_id) do update set
                title_model_id = excluded.title_model_id, title_prompt = excluded.title_prompt`;
        return next;
    },
};
