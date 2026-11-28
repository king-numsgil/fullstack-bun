// Transport-agnostic execution: validate, run, compute tags. Both adapters call this.
import { RpcError, toIssues } from "./errors.ts";
import type { AnyProcedure } from "./procedure.ts";

export interface ProcedureResult {
    data: unknown;
    /** Query: tags the result depends on. Mutation: tags to invalidate. */
    tags: string[];
}

/**
 * Runs one procedure call, the same way for every transport: validates the raw input
 * with the procedure's schema (throwing INVALID_INPUT with the issues if it does not
 * fit), calls the handler with the context and the validated input, and works out
 * the tags. Publishing invalidations is left to the caller.
 */
export async function runProcedure(procedure: AnyProcedure, ctx: unknown, rawInput: unknown): Promise<ProcedureResult> {
    let input: unknown = undefined;
    if (procedure.input) {
        const result = await procedure.input["~standard"].validate(rawInput);
        if (result.issues) {
            throw new RpcError("INVALID_INPUT", "Invalid input", toIssues(result.issues));
        }
        input = result.value;
    }

    // The router erases each handler's own types; the schema above is what
    // guarantees `input` has the shape this handler declared.
    const handler = procedure.handler as (ctx: unknown, input: unknown) => unknown;
    const data = await handler(ctx, input);

    const tagsOption = procedure.tags;
    const tags =
        typeof tagsOption === "function"
            ? (tagsOption as (input: unknown, output: unknown) => readonly string[])(input, data)
            : (tagsOption ?? []);
    return { data, tags: [...new Set(tags)] };
}
