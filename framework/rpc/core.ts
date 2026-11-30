// Transport-agnostic execution: middleware, validate, run, compute tags. Both adapters call this.
import { RpcError, toIssues } from "./errors.ts";
import type { AnyProcedure, CallInfo, CallResult, MiddlewareArgs } from "./procedure.ts";

export interface ProcedureResult {
    data: unknown;
    /** Query: tags the result depends on. Mutation: tags to invalidate. */
    tags: string[];
}

type ErasedMiddleware = (args: MiddlewareArgs<unknown, unknown>) => Promise<CallResult>;

/**
 * Runs one procedure call, the same way for every transport: its middleware first,
 * outermost first, each passing a context to the next; then the procedure itself.
 * Middleware runs before input validation, so a refused caller learns nothing about
 * the input's expected shape. Publishing invalidations is left to the caller.
 */
export async function runProcedure(
    procedure: AnyProcedure,
    ctx: unknown,
    rawInput: unknown,
    call: CallInfo,
): Promise<ProcedureResult> {
    // guard() checked at compile time that each middleware hands the next one the
    // context it expects; at runtime they are chained as they were declared.
    const chain = (procedure.middleware ?? []).map(
        (middleware) => middleware["~middleware"] as unknown as ErasedMiddleware,
    );
    // CallResult is opaque to middleware authors; here it is the ProcedureResult underneath.
    const step = async (index: number, current: unknown): Promise<ProcedureResult> => {
        const run = chain[index];
        if (!run) {
            return runHandler(procedure, current, rawInput);
        }
        let called = false;
        const result = await run({
            ctx: current,
            call,
            next: async (nextCtx) => {
                if (called) {
                    throw new Error(`Middleware for ${call.key} called next() twice`);
                }
                called = true;
                return (await step(index + 1, nextCtx)) as unknown as CallResult;
            },
        });
        if (!called) {
            throw new Error(`Middleware for ${call.key} returned without calling next() or throwing`);
        }
        return result as unknown as ProcedureResult;
    };
    return step(0, ctx);
}

/**
 * Validates the raw input with the procedure's schema (throwing INVALID_INPUT with the
 * issues if it does not fit), calls the handler, and works out the tags.
 */
async function runHandler(procedure: AnyProcedure, ctx: unknown, rawInput: unknown): Promise<ProcedureResult> {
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
            ? (tagsOption as (input: unknown, output: unknown, ctx: unknown) => readonly string[])(input, data, ctx)
            : (tagsOption ?? []);
    return { data, tags: [...new Set(tags)] };
}
