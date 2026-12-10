// debug_sleep: an admin-only MCP tool that waits, to measure how Claude's clients treat long
// tool calls (TODO.md, MCP: "Image generation (TAMS)"). Each call logs JSON lines starting
// with DEBUG_SLEEP, read on the droplet with journalctl. Temporary: removed once the answers
// are in docs/mcp-clients.md.
import { RpcError } from "@numsgil/framework/errors";
import type { AuthedContext } from "./procedures.ts";

export const DEBUG_SLEEP_LOG = "DEBUG_SLEEP";

export interface SleepInput {
    seconds: number;
    progress: boolean;
    every: number;
}

/** One log line: the marker, then JSON with the call's id and the seconds since it started. */
function log(call: string, started: number, event: string, more: Record<string, unknown> = {}): void {
    const elapsed = Math.round((Date.now() - started) / 100) / 10;
    console.log(
        `${DEBUG_SLEEP_LOG} ${JSON.stringify({ call, event, elapsed, at: new Date().toISOString(), ...more })}`,
    );
}

/**
 * Waits `seconds`, sending progress every `every` seconds when `progress` is on, and logs
 * when it starts, each progress (and whether it could be sent), and how it ends: done, or
 * cancelled by the client (with the reason it gave).
 */
export async function debugSleep(ctx: AuthedContext, input: SleepInput): Promise<{ text: string }> {
    if (ctx.user.role !== "admin") {
        throw new RpcError("FORBIDDEN", "Only an admin may run debug_sleep");
    }
    const call = crypto.randomUUID().slice(0, 8);
    const started = Date.now();
    const signal = ctx.mcp?.signal;
    log(call, started, "start", {
        seconds: input.seconds,
        progress: input.progress,
        every: input.every,
        transport: ctx.mcp ? "mcp" : "rpc",
        // Whether progress() reaches the client (a progress token, or a task's status): without
        // it, the "progress" lines only count our attempts.
        progressReaches: ctx.mcp?.progressRequested ?? false,
        taskId: ctx.mcp?.taskId ?? null,
        client: ctx.mcp?.client ?? null,
    });
    let sent = 0;
    for (let second = 1; second <= input.seconds; second++) {
        await Bun.sleep(1000);
        if (signal?.aborted) {
            log(call, started, "cancelled", { reason: String(signal.reason) });
            throw new RpcError("INTERNAL", "Cancelled by the client");
        }
        if (input.progress && ctx.mcp && second % input.every === 0 && second < input.seconds) {
            try {
                await ctx.mcp.progress(second, input.seconds, `${second} s of ${input.seconds}`);
                if (ctx.mcp.progressRequested) sent++;
                log(call, started, "progress", { second, sent: ctx.mcp.progressRequested });
            } catch (error) {
                log(call, started, "progress-failed", { second, error: String(error) });
            }
        }
    }
    log(call, started, "done", { sent });
    return { text: `Slept ${input.seconds} s, with ${sent} progress notification(s).` };
}
