import { expect, test } from "bun:test";
import * as v from "valibot";
import { ulid, ulidSchema, ulidTime } from "../server/ulid.ts";

test("a ULID is 26 characters of Crockford's base 32, and passes its own schema", () => {
    for (let i = 0; i < 100; i++) {
        const id = ulid();
        expect(id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
        expect(v.is(ulidSchema, id)).toBe(true);
    }
    for (const bad of [
        "",
        "1",
        "01ARZ3NDEKTSV4RRFFQ69G5FAVX",
        "01arz3ndektsv4rrffq69g5fav",
        "81ARZ3NDEKTSV4RRFFQ69G5FAV",
    ]) {
        expect(v.is(ulidSchema, bad)).toBe(false);
    }
});

test("its first 10 characters are its time, so text order is creation order", () => {
    // The specification's example: 1469918176385 ms is 01ARYZ6S41.
    expect(ulid(1469918176385).slice(0, 10)).toBe("01ARYZ6S41");
    expect(ulidTime(ulid(1469918176385)).getTime()).toBe(1469918176385);
    const times = [0, 1, 31, 32, 1_000_000, Date.now(), 2 ** 48 - 1];
    const ids = times.map((time) => ulid(time));
    expect(ids.map((id) => ulidTime(id).getTime())).toEqual(times);
    expect([...ids].reverse().sort()).toEqual(ids);
});
