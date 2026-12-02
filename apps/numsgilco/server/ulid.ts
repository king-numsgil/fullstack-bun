// ULIDs: the ids of spaces and notes. 26 characters of Crockford's base 32: 10 for the time
// of creation (milliseconds since 1970, 48 bits), then 16 random (80 bits). They sort by
// creation time as plain text, which the `ulid` domain in the database keeps (collation "C").
import * as v from "valibot";

/** A ULID, as the database and URLs carry it (uppercase). */
export type Ulid = string;

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** The first character is at most 7: 10 characters hold 50 bits, the time only 48. */
const PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

/** Input validation for an id from a URL or a call. */
export const ulidSchema = v.pipe(v.string(), v.regex(PATTERN, "Not a valid id"));

/** A new ULID for `time` (default: now). Two made in the same millisecond do not sort by order of creation. */
export function ulid(time = Date.now()): Ulid {
    let id = "";
    let rest = time;
    for (let i = 0; i < 10; i++) {
        id = ALPHABET.charAt(rest % 32) + id;
        rest = Math.floor(rest / 32);
    }
    // 256 is a multiple of 32, so taking 5 bits of each byte keeps every character equally likely.
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
        id += ALPHABET.charAt(byte & 31);
    }
    return id;
}

/** When a ULID was made: its first 10 characters. */
export function ulidTime(id: Ulid): Date {
    let time = 0;
    for (const char of id.slice(0, 10)) {
        time = time * 32 + ALPHABET.indexOf(char);
    }
    return new Date(time);
}
