// What the chat procedures get in `ctx.chats`: the runtime that streams replies, the provider
// client, the key sealer, and the providers' model lists, kept a few minutes.
import { createProviderClient, ProviderError, type HostCheck, type ProviderClient } from "./provider.ts";
import { createChatRuntime, type ChatRuntime, type ChatRuntimeOptions } from "./runtime.ts";
import type { Secrets } from "./secrets.ts";
import { chatStore } from "./store.ts";

export interface ChatServicesOptions extends Omit<ChatRuntimeOptions, "client"> {
    /** Default: public HTTPS hosts only. Tests allow their fake provider. */
    checkHost?: HostCheck;
}

export interface ChatServices {
    runtime: ChatRuntime;
    client: ProviderClient;
    secrets: Secrets | null;
    /** The tools a project may turn on (the app's MCP tools). */
    tools: { name: string; description: string; readOnly: boolean }[];
    /** The ids a provider lists, fetched at most every few minutes. */
    listModels(userId: number, providerId: string): Promise<string[]>;
    /** Forgets a provider's list (its key changed, or it was removed). */
    forgetModels(providerId: string): void;
}

/** How long a provider's model list is kept. */
const MODELS_KEPT_MS = 5 * 60 * 1000;

export function createChatServices(options: ChatServicesOptions): ChatServices {
    const client = createProviderClient({ checkHost: options.checkHost });
    const runtime = createChatRuntime({ ...options, client });
    const lists = new Map<string, { ids: string[]; until: number }>();
    return {
        runtime,
        client,
        secrets: options.secrets,
        tools: (options.tools?.list ?? []).map(({ name, description, readOnly }) => ({ name, description, readOnly })),
        async listModels(userId, providerId) {
            // Read first: it is what refuses someone else's provider, cached or not.
            const provider = await chatStore.providerSecret(options.db, userId, providerId);
            const kept = lists.get(providerId);
            if (kept && kept.until > Date.now()) return kept.ids;
            if (!provider.keyCipher) throw new ProviderError("That provider was removed");
            if (!options.secrets)
                throw new ProviderError("The server has no CHAT_SECRET: it cannot read provider keys");
            const key = await options.secrets.open(provider.keyCipher);
            const ids = await client.models({ baseUrl: provider.baseUrl, key });
            lists.set(providerId, { ids, until: Date.now() + MODELS_KEPT_MS });
            return ids;
        },
        forgetModels(providerId) {
            lists.delete(providerId);
        },
    };
}
