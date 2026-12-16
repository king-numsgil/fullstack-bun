// The chat's live query tags, shared by the server and the browser (strings only).

/** An open chat: its outline, and the deltas of a reply streaming in it. */
export const chatTag = (chatId: string) => `chat:${chatId}`;

/** A user's projects, chats (the sidebar), providers, models and settings. */
export const userChatsTag = (userId: number) => `chats:user:${userId}`;
