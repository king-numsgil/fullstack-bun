import type { StandardSchemaV1 } from "./schema.ts";

/**
 * What went wrong, in a way both transports understand. Over HTTP each code becomes
 * a status (see `httpStatus`); over the WebSocket the code itself is sent.
 */
export type RpcErrorCode =
    | "INVALID_INPUT"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "METHOD_NOT_ALLOWED"
    | "CONFLICT"
    | "TOO_MANY_REQUESTS"
    | "INTERNAL"
    | "DISCONNECTED";

/** How each code maps to HTTP for the REST adapter. */
export const httpStatus: Record<RpcErrorCode, number> = {
    INVALID_INPUT: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    METHOD_NOT_ALLOWED: 405,
    CONFLICT: 409,
    TOO_MANY_REQUESTS: 429,
    INTERNAL: 500,
    DISCONNECTED: 503,
};

/** One validation problem: a message and where in the input it is, like ["title"]. */
export interface RpcIssue {
    message: string;
    path: string[];
}

/** What crosses the wire, on both transports. */
export interface RpcErrorPayload {
    code: RpcErrorCode;
    message: string;
    issues?: RpcIssue[];
}

/**
 * An error the client is meant to see. Throw it from a procedure handler to choose
 * the code and message; the client's call rejects with an RpcError carrying the same
 * code. Any other error a handler throws reaches the client as INTERNAL.
 *
 * @example
 * throw new RpcError("NOT_FOUND", `No todo ${input.id}`);
 */
export class RpcError extends Error {
    constructor(
        readonly code: RpcErrorCode,
        message: string,
        readonly issues?: RpcIssue[],
    ) {
        super(message);
        this.name = "RpcError";
    }

    /** Rebuilds an RpcError on the client from what the server sent. */
    static fromPayload(payload: RpcErrorPayload): RpcError {
        return new RpcError(payload.code, payload.message, payload.issues);
    }
}

/** Turns a schema library's validation issues into plain, sendable ones. */
export function toIssues(issues: ReadonlyArray<StandardSchemaV1.Issue>): RpcIssue[] {
    return issues.map((issue) => ({
        message: issue.message,
        path: (issue.path ?? []).map((segment) =>
            String(typeof segment === "object" && segment !== null ? segment.key : segment),
        ),
    }));
}

/**
 * Turns anything a handler threw into what is sent to the client. RpcErrors keep
 * their code and message. Anything else becomes INTERNAL, and its real message is
 * only sent when `exposeInternal` is true (in development), so production never
 * leaks internals like SQL errors or file paths.
 */
export function toPayload(error: unknown, exposeInternal: boolean): RpcErrorPayload {
    if (error instanceof RpcError) {
        return { code: error.code, message: error.message, ...(error.issues ? { issues: error.issues } : {}) };
    }
    const message = exposeInternal && error instanceof Error ? error.message : "Internal error";
    return { code: "INTERNAL", message };
}
