// OAuth clients, known by their Client ID Metadata Document: the client_id is an HTTPS URL,
// and the JSON there lists the client's name and redirect URIs. Nothing is registered or
// stored: the server fetches the document when a sign-in starts. Claude uses one when the
// server's metadata offers it (Claude Code's: https://claude.ai/oauth/claude-code-client-metadata).
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { OAuthError } from "./protocol.ts";

/** A client, as its metadata document describes it. */
export interface ClientMetadata {
    /** The document's URL. */
    clientId: string;
    /** Its host: what the consent page names, since the rest of the document is the client's own claim. */
    host: string;
    /** The name the document gives, if any (self-asserted: show it as such). */
    name: string | null;
    redirectUris: string[];
}

/** Fetches the JSON at a client_id URL. The default refuses private addresses; tests replace it. */
export type FetchClientMetadata = (clientId: string) => Promise<unknown>;

/**
 * Whether `value` can be a client_id: an HTTPS URL with a path, no fragment and no
 * credentials (draft-ietf-oauth-client-id-metadata-document).
 */
export function isClientIdUrl(value: string): boolean {
    const url = URL.parse(value);
    return (
        url !== null &&
        url.protocol === "https:" &&
        url.pathname !== "/" &&
        url.hash === "" &&
        url.username === "" &&
        url.password === ""
    );
}

function isPrivateIPv4(address: string): boolean {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19))
    );
}

/** Loopback, private, link-local, shared, multicast and reserved addresses: not the public internet. */
export function isPrivateAddress(address: string): boolean {
    if (isIP(address) === 4) {
        return isPrivateIPv4(address);
    }
    const lower = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped?.[1]) {
        return isPrivateIPv4(mapped[1]);
    }
    return (
        lower === "::" ||
        lower === "::1" ||
        lower.startsWith("fc") ||
        lower.startsWith("fd") ||
        lower.startsWith("fe8") ||
        lower.startsWith("fe9") ||
        lower.startsWith("fea") ||
        lower.startsWith("feb") ||
        lower.startsWith("ff")
    );
}

/** Documents are small: a name, a few URLs. */
const MAX_DOCUMENT_BYTES = 16 * 1024;

/**
 * The default fetcher. Anyone can start a sign-in with any client_id, so this is a request
 * an outsider chooses the target of: it refuses hosts that resolve to a private address
 * (the server's own network), follows no redirects, and gives up after 5 seconds and 16 KB.
 */
export const fetchClientMetadata: FetchClientMetadata = async (clientId) => {
    const url = new URL(clientId);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
        throw new OAuthError("invalid_client", "The client_id's host is not on the public internet");
    }
    const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: { Accept: "application/json" },
    });
    if (!response.ok) {
        throw new OAuthError("invalid_client", `The client metadata document answered ${response.status}`);
    }
    const text = await response.text();
    if (text.length > MAX_DOCUMENT_BYTES) {
        throw new OAuthError("invalid_client", "The client metadata document is too large");
    }
    return JSON.parse(text);
};

function strings(value: unknown): string[] | null {
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

/** Checks a fetched document and reads what the server needs from it. */
export function parseClientMetadata(clientId: string, document: unknown): ClientMetadata {
    if (typeof document !== "object" || document === null) {
        throw new OAuthError("invalid_client", "The client metadata document is not a JSON object");
    }
    const fields = document as Record<string, unknown>;
    if (fields.client_id !== clientId) {
        throw new OAuthError("invalid_client", "The client metadata document's client_id is not its own URL");
    }
    const redirectUris = strings(fields.redirect_uris);
    if (redirectUris === null || redirectUris.length === 0) {
        throw new OAuthError("invalid_client", "The client metadata document lists no redirect_uris");
    }
    const method = fields.token_endpoint_auth_method;
    if (method !== undefined && method !== "none") {
        throw new OAuthError("invalid_client", "Only public clients (token_endpoint_auth_method none) are supported");
    }
    return {
        clientId,
        host: new URL(clientId).host,
        name: typeof fields.client_name === "string" ? fields.client_name : null,
        redirectUris,
    };
}

/** Documents are kept this long; a client changing its redirect URIs waits at most that. */
const CACHE_MS = 5 * 60_000;

/** Resolves client_ids to their documents, through `load`, with a short cache. */
export function createClientResolver(
    load: FetchClientMetadata,
    trusted: readonly string[] | undefined,
): (clientId: string) => Promise<ClientMetadata> {
    const cache = new Map<string, { client: ClientMetadata; until: number }>();
    return async (clientId) => {
        if (!isClientIdUrl(clientId)) {
            throw new OAuthError("invalid_client", "client_id must be the HTTPS URL of a client metadata document");
        }
        if (trusted !== undefined && !trusted.includes(clientId)) {
            throw new OAuthError("invalid_client", "This client is not allowed here");
        }
        const cached = cache.get(clientId);
        if (cached && cached.until > Date.now()) {
            return cached.client;
        }
        let document: unknown;
        try {
            document = await load(clientId);
        } catch (error) {
            throw error instanceof OAuthError
                ? error
                : new OAuthError("invalid_client", "The client metadata document could not be fetched");
        }
        const client = parseClientMetadata(clientId, document);
        cache.set(clientId, { client, until: Date.now() + CACHE_MS });
        return client;
    };
}
