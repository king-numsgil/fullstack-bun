// Values on the wire. seroval's JSON tree mode keeps Date, Map, Set, BigInt,
// undefined, shared references... and decodes without eval, so it is safe to
// use on what clients send (the schemas still validate the result).
import { fromJSON, type SerovalJSON } from "seroval/read";
import { toJSON } from "seroval/write";
import { RpcError } from "./errors.ts";

export type { SerovalJSON };

/** HTTP media type for a seroval JSON tree, for Accept and Content-Type. */
export const SEROVAL_MEDIA_TYPE = "application/vnd.seroval+json";

/** Turns a value into a seroval tree: plain JSON that still knows a Date is a Date. */
export function encode(value: unknown): SerovalJSON {
    return toJSON(value);
}

/**
 * Rebuilds the value from a seroval tree. Safe on data from untrusted peers: it runs
 * no code, and refuses absurdly deep nesting. A malformed tree becomes INVALID_INPUT.
 * It does not check the value's shape; procedure input schemas do that afterwards.
 */
export function decode(tree: unknown): unknown {
    try {
        return fromJSON(tree as SerovalJSON, { depthLimit: 64 });
    } catch {
        throw new RpcError("INVALID_INPUT", "Input is not a valid seroval tree");
    }
}
