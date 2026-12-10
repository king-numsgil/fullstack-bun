// What generate and get_job answer: the call, its renders' addresses and how to embed them,
// and a preview of each for the model to see.
import { RpcError } from "@numsgil/framework/errors";
import type { ToolOption } from "@numsgil/framework/server";
import type { Ulid } from "../ulid.ts";
import { preview } from "./images.ts";
import type { Outcome } from "./jobs.ts";
import type { Render } from "./store.ts";

/** A call's answer: done with its renders, or still working (get_job waits again). */
export type CallAnswer =
    { id: Ulid; status: "done"; renders: Render[]; previews: string[] } | { id: Ulid; status: "working" };

/** The answer for an outcome; a failure throws, worded for the model. */
export async function answerFor(id: Ulid, outcome: Outcome | null): Promise<CallAnswer> {
    if (outcome === null) return { id, status: "working" };
    if (!outcome.ok) throw new RpcError("INVALID_INPUT", `The call failed and was deleted: ${outcome.error}`);
    return {
        id,
        status: "done",
        renders: outcome.renders,
        previews: await Promise.all(outcome.pngs.map((png) => preview(png))),
    };
}

/** The answer as the model reads it. */
export function answerText(answer: CallAnswer): string {
    if (answer.status === "working") {
        return `Call ${answer.id} is still rendering. Wait for it with get_job (id "${answer.id}"); it keeps going on the server meanwhile.`;
    }
    const count = answer.renders.length;
    return [
        `Call ${answer.id}: ${count} render${count === 1 ? "" : "s"}, kept in the user's Gallery on numsgil.co.`,
        ...answer.renders.map(
            (render) =>
                `- render ${render.id}: ${render.width}x${render.height}, seed ${render.seed ?? "unknown"}, ${render.url}\n  in a note: ![[render:${render.id}]]`,
        ),
    ].join("\n");
}

/** The `tool` option of generate and get_job: the text, then each preview. */
export function callTool(description: string, annotations: ToolOption<unknown>["annotations"]): ToolOption<CallAnswer> {
    return {
        description,
        annotations,
        content: (answer) => [
            { type: "text", text: answerText(answer) },
            ...(answer.status === "done"
                ? answer.previews.map((data) => ({ type: "image" as const, data, mimeType: "image/jpeg" }))
                : []),
        ],
    };
}
