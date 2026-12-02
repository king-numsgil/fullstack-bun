import { RpcError } from "@numsgil/framework/errors";

/** A failure as a sentence for the person who caused it. */
export function messageFor(error: unknown): string {
    if (error instanceof RpcError) {
        const details = (error.issues ?? []).map((issue) =>
            issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
        );
        return details.length > 0 ? details.join("; ") : error.message;
    }
    return "Something went wrong";
}
