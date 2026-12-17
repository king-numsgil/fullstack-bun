// What the chat's rows are, as the procedures and the page see them. Shared with the browser
// as types only.
import type { Params } from "./params.ts";
import type { PresetId, Usage } from "./provider.ts";

/** A provider as its owner sees it: never the key, only its last 4 characters. */
export interface ChatProvider {
    id: string;
    name: string;
    preset: PresetId | null;
    baseUrl: string;
    keyHint: string;
    /** Removed: its key is gone and its models are inactive. */
    removed: boolean;
    createdAt: Date;
}

/** A model the user added. */
export interface ChatModel {
    id: string;
    providerId: string;
    providerName: string;
    /** The provider's id for it. */
    model: string;
    name: string;
    params: Params;
    vision: boolean;
    tools: boolean;
    sendReasoning: boolean;
    /** Removed (or its provider was): kept for its chats, out of the pickers. */
    active: boolean;
}

/** A tool's setting in a project; a tool not listed is off. */
export type ToolSetting = "on" | "ask";

export interface ChatProject {
    id: string;
    name: string;
    systemPrompt: string;
    /** A note whose rendered Markdown replaces `systemPrompt` while it can be read. */
    noteId: string | null;
    /** The model new chats start with. */
    modelId: string | null;
    params: Params;
    tools: Record<string, ToolSetting>;
    createdAt: Date;
    updatedAt: Date;
}

/** A chat in the sidebar. */
export interface ChatSummary {
    id: string;
    projectId: string;
    title: string;
    updatedAt: Date;
}

export interface Chat extends ChatSummary {
    modelId: string;
    params: Params;
    /** Renamed by hand: never titled again. */
    titleSet: boolean;
    /** The message the chat shows the path to; null while empty. */
    currentLeaf: string | null;
    createdAt: Date;
}

export type MessageStatus = "streaming" | "awaiting_approval" | "done" | "error" | "stopped";

/** A render a tool made or showed, by id and address (never its pixels). */
export interface StepRender {
    id: string;
    url: string;
    thumbUrl: string;
    width: number;
    height: number;
}

/** A tool call in a round, and what came of it. */
export interface ToolCallStep {
    /** The provider's id for the call. */
    id: string;
    name: string;
    /** As the model wrote them: JSON text, maybe malformed. */
    arguments: string;
    /** "pending": waiting for the user (the message is `awaiting_approval`). */
    approval: "auto" | "pending" | "allowed" | "refused";
    /** Null until it ran (or was refused). */
    result: { text: string; isError: boolean; renders: StepRender[] } | null;
}

/** One round of the model: what it thought, wrote and called, in that order. */
export interface Round {
    reasoning: string;
    content: string;
    calls: ToolCallStep[];
    /** How its stream ended (absent on rounds from before this was kept, and while streaming). */
    end?: RoundEnd;
}

/** How a round's stream ended: what tells a complete answer from a broken connection. */
export interface RoundEnd {
    /** The provider's `finish_reason` (`stop`, `length`, `tool_calls`...), if it sent one. */
    reason: string | null;
    /** Whether the stream's closing `[DONE]` came. */
    done: boolean;
    /** Events (data lines) received. */
    chunks: number;
    /** From the request to the stream's end. */
    ms: number;
}

/** A message in the chat's outline: enough to draw the tree and know when to fetch. */
export interface MessageOutline {
    id: string;
    parentId: string | null;
    role: "user" | "assistant";
    status: MessageStatus;
    version: number;
}

/** A message's body, fetched once per version. */
export interface MessageBody extends MessageOutline {
    /** The user's text, or the reply's last round's text. */
    content: string;
    /** A reply's rounds; empty for the user's messages. */
    steps: Round[];
    /** The reply's last round as HTML, once done (while streaming, the page shows text). */
    html: string;
    modelId: string | null;
    params: Params | null;
    usage: Usage | null;
    error: string | null;
    createdAt: Date;
    finishedAt: Date | null;
}

/** An open chat: the chat, and its messages' outline. */
export interface ChatOutline {
    chat: Chat;
    messages: MessageOutline[];
}

/**
 * What the server pushes on a chat's tag while a reply streams: text appended to a round's
 * reasoning or content at `offset` (its length before), or a round's tool calls as they now
 * are. A page whose copy is not at `offset` fetches the body again.
 */
export type ChatDelta =
    | { kind: "text"; id: string; round: number; field: "reasoning" | "content"; offset: number; text: string }
    | { kind: "calls"; id: string; round: number; calls: ToolCallStep[] };

/** The user's chat settings. */
export interface ChatSettings {
    titleModelId: string | null;
    titlePrompt: string;
}
