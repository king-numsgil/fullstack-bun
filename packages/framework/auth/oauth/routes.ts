// The OAuth 2.1 authorization server: discovery documents, /oauth/authorize, the consent
// API the app's consent page calls, /oauth/token and /oauth/revoke. Claude and other MCP
// clients sign in here; see createOAuthServer.
import type { SQL } from "bun";
import { httpStatus, RpcError, toPayload } from "../../rpc/errors.ts";
import { createOriginCheck, publicOrigin } from "../../rpc/origin.ts";
import { readSession, sessionToken, type Session } from "../sessions.ts";
import { createClientResolver, fetchClientMetadata, type ClientMetadata, type FetchClientMetadata } from "./clients.ts";
import { createGrant, readGrantSession, readGrantSessionById, refreshGrant, revokeToken } from "./grants.ts";
import {
    canonicalUrl,
    errorResponse,
    OAuthError,
    pkceMatches,
    randomToken,
    redirectMatches,
    tokenResponse,
} from "./protocol.ts";

export interface OAuthServerOptions {
    db: SQL;
    /**
     * The app's consent page: a route of its own, which reads `?request=<id>`, shows what
     * is asked through `createOAuthConsent()` (`@numsgil/framework/auth/client`), has the
     * person log in if needed, then allows or denies. Default "/oauth/consent".
     */
    consentPage?: string;
    /** The path of the protected resource (the MCP endpoint). Default "/mcp". */
    resourcePath?: string;
    /**
     * The site's public origin, like "https://numsgil.co": the issuer, and the base of the
     * resource's URL (tokens are bound to it), and allowed to answer the consent. Default:
     * PUBLIC_ORIGIN, else each request's own origin, which is wrong behind a proxy that
     * terminates HTTPS.
     */
    origin?: string;
    /** The one scope a grant gets (besides `offline_access`). Default "mcp". */
    scope?: string;
    /** How long an access token lasts, in seconds. Default 3600. */
    accessTokenSeconds?: number;
    /** Only these client_ids (metadata document URLs) may sign in. Default: any client with a valid document. */
    trustedClients?: readonly string[];
    /** Fetches a client's metadata document. Default: HTTPS only, public addresses only. Tests replace it. */
    fetchClientMetadata?: FetchClientMetadata;
    /** As for the RPC server: pages on other origins allowed to answer the consent. */
    allowedOrigins?: readonly string[];
}

export interface OAuthServer {
    /** The routes, to spread into `Bun.serve`'s routes. */
    routes: Record<
        string,
        { GET?: (request: Bun.BunRequest) => Promise<Response>; POST?: (request: Bun.BunRequest) => Promise<Response> }
    >;
    /**
     * For the protected resource: the session an access token gives (the grant's user, as
     * `ctx.user` would be), or the 401 that tells the client where to sign in. Tokens work
     * at the resource they were issued for only.
     */
    authenticate(request: Request): Promise<{ session: Session } | { response: Response }>;
    /**
     * The session of a grant by its id (`session.id` from `authenticate`), while the grant
     * lasts, or null: for work that outlives the request, such as an MCP task run again after
     * a restart (`createMcpServer`'s `tasks.restore`).
     */
    restoreSession(id: string): Promise<Session | null>;
}

/** A sign-in waiting for the person's answer on the consent page. */
interface PendingConsent {
    client: ClientMetadata;
    redirectUri: string;
    state: string | null;
    challenge: string;
    scope: string;
    resource: string;
    until: number;
}

/** An answered sign-in: what the client trades for tokens, once, within a minute. */
interface IssuedCode {
    clientId: string;
    clientHost: string;
    redirectUri: string;
    challenge: string;
    scope: string;
    resource: string;
    userId: number;
    until: number;
}

const CONSENT_MS = 10 * 60_000;
const CODE_MS = 60_000;

/** Drops the expired entries of a map of `{ until }` values. */
function sweep(map: Map<string, { until: number }>): void {
    const now = Date.now();
    for (const [key, value] of map) {
        if (value.until <= now) {
            map.delete(key);
        }
    }
}

/**
 * The OAuth 2.1 authorization server for the app's protected resource (its MCP endpoint),
 * as Claude expects it:
 * - Discovery: `/.well-known/oauth-protected-resource` (also under the resource's path,
 *   RFC 9728), `/.well-known/oauth-authorization-server` (RFC 8414) and
 *   `/.well-known/openid-configuration` (probed by some clients).
 * - Clients are known by their Client ID Metadata Document (an HTTPS client_id); nothing
 *   is registered. Public clients only, with S256 PKCE and the `resource` parameter.
 * - `GET /oauth/authorize` checks the request, then sends the browser to the app's consent
 *   page with `?request=<id>`. The page reads the request (`GET /oauth/request?id=`) and
 *   answers it (`POST /oauth/answer` `{ request, allow }`, with the session cookie), and
 *   goes where the answer says: back to the client, with a code or `access_denied`.
 * - `POST /oauth/token`: codes and refresh tokens (rotated) for tokens. `POST /oauth/revoke`.
 *
 * A grant is a session of its own (kind 'oauth'), so it ends like one: after 30 days
 * unused, when the user changes their password, or when it is revoked. Pending consents
 * and codes live in this process's memory: a restart only drops sign-ins in progress.
 */
export function createOAuthServer(options: OAuthServerOptions): OAuthServer {
    const { db } = options;
    const consentPage = options.consentPage ?? "/oauth/consent";
    const resourcePath = options.resourcePath ?? "/mcp";
    const scope = options.scope ?? "mcp";
    const accessSeconds = options.accessTokenSeconds ?? 3600;
    const resolveClient = createClientResolver(
        options.fetchClientMetadata ?? fetchClientMetadata,
        options.trustedClients,
    );
    const origin = options.origin ?? publicOrigin();
    const originAllowed = createOriginCheck([...(options.allowedOrigins ?? []), ...(origin ? [origin] : [])]);
    const pending = new Map<string, PendingConsent>();
    const codes = new Map<string, IssuedCode>();

    const originOf = (request: Request) => origin ?? new URL(request.url).origin;
    const resourceOf = (request: Request) => canonicalUrl(originOf(request) + resourcePath) ?? "";
    const resourceMetadataUrl = (request: Request) =>
        `${originOf(request)}/.well-known/oauth-protected-resource${resourcePath}`;

    function serverMetadata(request: Request) {
        const issuer = originOf(request);
        return {
            issuer,
            authorization_endpoint: `${issuer}/oauth/authorize`,
            token_endpoint: `${issuer}/oauth/token`,
            revocation_endpoint: `${issuer}/oauth/revoke`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
            revocation_endpoint_auth_methods_supported: ["none"],
            scopes_supported: [scope, "offline_access"],
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true,
        };
    }

    function resourceMetadata(request: Request) {
        return {
            resource: resourceOf(request),
            authorization_servers: [originOf(request)],
            scopes_supported: [scope],
            bearer_methods_supported: ["header"],
        };
    }

    /** Back to the client's redirect URI with `params` (and state, and the issuer: RFC 9207). */
    function redirectBack(
        request: Request,
        to: { redirectUri: string; state: string | null },
        params: Record<string, string>,
    ) {
        const target = new URL(to.redirectUri);
        for (const [key, value] of Object.entries(params)) {
            target.searchParams.set(key, value);
        }
        if (to.state !== null) {
            target.searchParams.set("state", to.state);
        }
        target.searchParams.set("iss", originOf(request));
        return target.href;
    }

    /** What is wrong before the redirect URI is trusted is shown, never sent back (no open redirect). */
    function refusal(message: string): Response {
        return new Response(`This sign-in request was refused: ${message}`, {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
    }

    async function authorize(request: Bun.BunRequest): Promise<Response> {
        const params = new URL(request.url).searchParams;
        let client: ClientMetadata;
        try {
            client = await resolveClient(params.get("client_id") ?? "");
        } catch (error) {
            return refusal(error instanceof OAuthError ? error.description : "unknown client");
        }
        const redirectUri = params.get("redirect_uri") ?? "";
        if (!redirectMatches(client.redirectUris, redirectUri)) {
            return refusal("redirect_uri is not one of the client's");
        }
        const to = { redirectUri, state: params.get("state") };
        const fail = (error: string, description: string) =>
            Response.redirect(redirectBack(request, to, { error, error_description: description }), 302);

        if (params.get("response_type") !== "code") {
            return fail("unsupported_response_type", "Only response_type=code is supported");
        }
        const challenge = params.get("code_challenge") ?? "";
        if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
            return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
        }
        const requested = (params.get("scope") ?? "").split(" ").filter((s) => s !== "");
        const unknown = requested.filter((s) => s !== scope && s !== "offline_access");
        if (unknown.length > 0) {
            return fail("invalid_scope", `Unknown scope: ${unknown.join(" ")}`);
        }
        const resource = resourceOf(request);
        const asked = params.get("resource");
        if (asked !== null && canonicalUrl(asked) !== resource) {
            return fail("invalid_target", `This server only grants access to ${resource}`);
        }

        sweep(pending);
        const id = randomToken();
        pending.set(id, {
            client,
            ...to,
            challenge,
            // Every grant has the scope; offline_access only says the client wants refresh tokens, which it always gets.
            scope: [scope, ...(requested.includes("offline_access") ? ["offline_access"] : [])].join(" "),
            resource,
            until: Date.now() + CONSENT_MS,
        });
        return new Response(null, { status: 302, headers: { Location: `${consentPage}?request=${id}` } });
    }

    /** A pending consent, or NOT_FOUND (expired, answered, or never was). */
    function pendingConsent(id: string): PendingConsent {
        const found = pending.get(id);
        if (!found || found.until <= Date.now()) {
            throw new RpcError("NOT_FOUND", "This sign-in request has expired: start again from the app");
        }
        return found;
    }

    /** JSON routes for the consent page, answering errors like the account routes. */
    function api(run: (request: Bun.BunRequest) => Promise<unknown>) {
        return async (request: Bun.BunRequest): Promise<Response> => {
            try {
                if (!originAllowed(request)) {
                    throw new RpcError("FORBIDDEN", "Cross-origin request refused");
                }
                return Response.json(await run(request), { headers: { "Cache-Control": "no-store" } });
            } catch (error) {
                const payload = toPayload(error, process.env.NODE_ENV !== "production");
                return Response.json({ error: payload }, { status: httpStatus[payload.code] });
            }
        };
    }

    async function token(request: Bun.BunRequest): Promise<Response> {
        let form: FormData;
        try {
            form = await request.formData();
        } catch {
            return errorResponse(
                new OAuthError("invalid_request", "Expected an application/x-www-form-urlencoded body"),
            );
        }
        const field = (name: string) => {
            const value = form.get(name);
            return typeof value === "string" ? value : "";
        };
        const resource = resourceOf(request);
        const asked = field("resource");
        try {
            if (asked !== "" && canonicalUrl(asked) !== resource) {
                throw new OAuthError("invalid_target", `This server only grants access to ${resource}`);
            }
            const grantType = field("grant_type");
            if (grantType === "authorization_code") {
                const code = codes.get(field("code"));
                codes.delete(field("code"));
                if (!code || code.until <= Date.now()) {
                    throw new OAuthError("invalid_grant", "Unknown or expired code");
                }
                if (code.clientId !== field("client_id") || code.redirectUri !== field("redirect_uri")) {
                    throw new OAuthError("invalid_grant", "The code was issued to another client or redirect_uri");
                }
                if (!pkceMatches(field("code_verifier"), code.challenge)) {
                    throw new OAuthError("invalid_grant", "code_verifier does not match the code_challenge");
                }
                const issued = await createGrant(db, code, accessSeconds);
                return tokenResponse(tokenBody(issued));
            }
            if (grantType === "refresh_token") {
                const issued = await refreshGrant(
                    db,
                    field("refresh_token"),
                    { clientId: field("client_id"), resource },
                    accessSeconds,
                );
                return tokenResponse(tokenBody(issued));
            }
            throw new OAuthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported");
        } catch (error) {
            if (error instanceof OAuthError) {
                return errorResponse(error);
            }
            throw error;
        }
    }

    const metadataRoute = (build: (request: Request) => unknown) => ({
        GET: async (request: Bun.BunRequest) => Response.json(build(request)),
    });

    function challengeResponse(request: Request, error: { code: string; description: string } | null): Response {
        const parts = [`resource_metadata="${resourceMetadataUrl(request)}"`, `scope="${scope}"`];
        if (error) {
            parts.unshift(`error="${error.code}"`, `error_description="${error.description}"`);
        }
        return Response.json(
            error ? { error: error.code, error_description: error.description } : { error: "unauthorized" },
            {
                status: 401,
                headers: { "WWW-Authenticate": `Bearer ${parts.join(", ")}` },
            },
        );
    }

    return {
        routes: {
            "/.well-known/oauth-protected-resource": metadataRoute(resourceMetadata),
            [`/.well-known/oauth-protected-resource${resourcePath}`]: metadataRoute(resourceMetadata),
            "/.well-known/oauth-authorization-server": metadataRoute(serverMetadata),
            "/.well-known/openid-configuration": metadataRoute(serverMetadata),
            "/oauth/authorize": { GET: authorize },
            "/oauth/request": {
                GET: api(async (request) => {
                    const consent = pendingConsent(new URL(request.url).searchParams.get("id") ?? "");
                    return {
                        client: { id: consent.client.clientId, host: consent.client.host, name: consent.client.name },
                        scope: consent.scope,
                    };
                }),
            },
            "/oauth/answer": {
                POST: api(async (request) => {
                    const body: unknown = await request.json().catch(() => null);
                    const fields = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
                    if (typeof fields.request !== "string" || typeof fields.allow !== "boolean") {
                        throw new RpcError("INVALID_INPUT", "Expected { request: string, allow: boolean }");
                    }
                    const consent = pendingConsent(fields.request);
                    if (!fields.allow) {
                        pending.delete(fields.request);
                        return {
                            redirect: redirectBack(request, consent, {
                                error: "access_denied",
                                error_description: "The user said no",
                            }),
                        };
                    }
                    const session = await readSession(db, sessionToken(request));
                    if (!session) {
                        throw new RpcError("UNAUTHORIZED", "Log in first");
                    }
                    pending.delete(fields.request);
                    sweep(codes);
                    const code = randomToken();
                    codes.set(code, {
                        clientId: consent.client.clientId,
                        clientHost: consent.client.host,
                        redirectUri: consent.redirectUri,
                        challenge: consent.challenge,
                        scope: consent.scope,
                        resource: consent.resource,
                        userId: session.user.id,
                        until: Date.now() + CODE_MS,
                    });
                    return { redirect: redirectBack(request, consent, { code }) };
                }),
            },
            "/oauth/token": { POST: token },
            "/oauth/revoke": {
                POST: async (request) => {
                    const form = await request.formData().catch(() => null);
                    const value = form?.get("token");
                    if (typeof value === "string" && value !== "") {
                        await revokeToken(db, value);
                    }
                    // RFC 7009: the same answer whether the token was known or not.
                    return tokenResponse({});
                },
            },
        },

        async authenticate(request) {
            const header = request.headers.get("authorization");
            if (header === null || !header.startsWith("Bearer ")) {
                return { response: challengeResponse(request, null) };
            }
            const session = await readGrantSession(db, header.slice("Bearer ".length).trim(), resourceOf(request));
            if (!session) {
                return {
                    response: challengeResponse(request, {
                        code: "invalid_token",
                        description: "The access token is unknown, expired or revoked",
                    }),
                };
            }
            return { session };
        },

        restoreSession: (id) => readGrantSessionById(db, id),
    };
}

function tokenBody(issued: { accessToken: string; refreshToken: string; expiresIn: number; scope: string }) {
    return {
        access_token: issued.accessToken,
        token_type: "Bearer",
        expires_in: issued.expiresIn,
        refresh_token: issued.refreshToken,
        scope: issued.scope,
    };
}
