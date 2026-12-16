// An open chat's message bodies, kept by id: fetched once per version, and grown by the deltas
// the server pushes while a reply streams. A fetched body and the deltas are both prefixes of
// the same text, so merging keeps the longer of the two; a delta ahead of what is here waits
// until a fetch catches up (a page opened mid-reply misses the text before its subscription).
import type { ChatDelta, MessageBody, MessageOutline, Round } from "@/server/chat/types.ts";

type Field = "reasoning" | "content";

interface Waiting {
    round: number;
    field: Field;
    offset: number;
    text: string;
}

export interface Bodies {
    /** The body of a message, as it is now. */
    get(id: string): MessageBody | undefined;
    /**
     * The ids among `messages` with no body yet, or one behind the outline: an older version,
     * or still going when the outline says it ended. (A body ahead of an outline not yet
     * refetched is left alone: fetching it again would bring the same.)
     */
    missing(messages: MessageOutline[]): string[];
    /** Fetched bodies, merged with what the deltas brought. */
    receive(bodies: MessageBody[]): void;
    /** A delta from the server; true when it found a gap (fetch the body again). */
    apply(delta: ChatDelta): boolean;
}

/** `onChange` runs after every change, to redraw. */
export function createBodies(onChange: () => void): Bodies {
    const bodies = new Map<string, MessageBody>();
    const waiting = new Map<string, Waiting[]>();

    const emptyRound = (): Round => ({ reasoning: "", content: "", calls: [] });

    /** The body's rounds, grown to hold `index`. */
    function roundsOf(body: MessageBody, index: number): Round[] {
        const steps = body.steps.map((round) => ({ ...round }));
        while (steps.length <= index) steps.push(emptyRound());
        return steps;
    }

    /** Puts text at `offset`; false when there is a gap before it. */
    function place(body: MessageBody, round: number, field: Field, offset: number, text: string): MessageBody | null {
        const steps = roundsOf(body, round);
        const target = steps[round] ?? emptyRound();
        const have = target[field];
        if (offset > have.length) return null;
        const end = offset + text.length;
        if (end <= have.length) return body;
        steps[round] = { ...target, [field]: have.slice(0, offset) + text };
        const last = steps.at(-1);
        return { ...body, steps, content: last?.content ?? body.content };
    }

    /** Applies the deltas that now fit, after a fetch or another delta. */
    function drain(id: string): void {
        const queue = waiting.get(id);
        let body = bodies.get(id);
        if (!queue || !body) return;
        let moved = true;
        while (moved) {
            moved = false;
            for (const [n, delta] of queue.entries()) {
                const next = place(body, delta.round, delta.field, delta.offset, delta.text);
                if (next) {
                    body = next;
                    queue.splice(n, 1);
                    moved = true;
                    break;
                }
            }
        }
        bodies.set(id, body);
        if (queue.length === 0) waiting.delete(id);
    }

    /** The longer of each field, round by round: both are prefixes of the same text. */
    function merge(fetched: MessageBody, kept: MessageBody | undefined): MessageBody {
        if (!kept || fetched.status !== "streaming") return fetched;
        const length = Math.max(fetched.steps.length, kept.steps.length);
        const steps: Round[] = [];
        for (let n = 0; n < length; n++) {
            const a = fetched.steps[n] ?? emptyRound();
            const b = kept.steps[n] ?? emptyRound();
            steps.push({
                reasoning: b.reasoning.length > a.reasoning.length ? b.reasoning : a.reasoning,
                content: b.content.length > a.content.length ? b.content : a.content,
                calls: a.calls.length >= b.calls.length ? a.calls : b.calls,
            });
        }
        return { ...fetched, steps, content: steps.at(-1)?.content ?? fetched.content };
    }

    return {
        get: (id) => bodies.get(id),
        missing: (messages) =>
            messages
                .filter((message) => {
                    const body = bodies.get(message.id);
                    const going = (status: string) => status === "streaming" || status === "awaiting_approval";
                    return (
                        !body ||
                        body.version < message.version ||
                        (going(body.status) && !going(message.status)) ||
                        (body.status === "awaiting_approval" && message.status === "streaming")
                    );
                })
                .map((message) => message.id),
        receive(fetched) {
            for (const body of fetched) {
                bodies.set(body.id, merge(body, bodies.get(body.id)));
                drain(body.id);
            }
            onChange();
        },
        apply(delta) {
            const body = bodies.get(delta.id);
            if (delta.kind === "calls") {
                if (body) {
                    const steps = roundsOf(body, delta.round);
                    const round = steps[delta.round] ?? emptyRound();
                    steps[delta.round] = { ...round, calls: delta.calls };
                    bodies.set(delta.id, { ...body, steps });
                    onChange();
                }
                return !body;
            }
            const entry: Waiting = { round: delta.round, field: delta.field, offset: delta.offset, text: delta.text };
            if (!body) {
                waiting.set(delta.id, [...(waiting.get(delta.id) ?? []), entry]);
                return true;
            }
            const next = place(body, delta.round, delta.field, delta.offset, delta.text);
            if (!next) {
                waiting.set(delta.id, [...(waiting.get(delta.id) ?? []), entry]);
                return true;
            }
            bodies.set(delta.id, next);
            drain(delta.id);
            onChange();
            return false;
        },
    };
}

/** The path from the first message to `leaf`, in order. */
export function pathTo(messages: MessageOutline[], leaf: string | null): MessageOutline[] {
    const byId = new Map(messages.map((message) => [message.id, message]));
    const path: MessageOutline[] = [];
    const seen = new Set<string>();
    for (let at = leaf ? byId.get(leaf) : undefined; at && !seen.has(at.id);) {
        seen.add(at.id);
        path.unshift(at);
        at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return path;
}

/** A message's siblings (the same parent), in order, for the ‹ n/m › arrows. */
export function siblingsOf(messages: MessageOutline[], message: MessageOutline): MessageOutline[] {
    return messages.filter((each) => each.parentId === message.parentId && each.role === message.role);
}
