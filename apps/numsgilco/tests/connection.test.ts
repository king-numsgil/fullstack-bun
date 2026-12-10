// What the page says when it loses its server (app/connection.ts): the cause, told apart
// by what still answers, and the toast in a real page when the server stops.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { diagnose } from "@/app/connection-cause.ts";
import { startServer } from "../server.ts";
import { fakeDiscord } from "./auth-helpers.ts";

const PROBE = "https://cdn.example/health.txt";

/** A fetch where `site` and `cdn` answer as given: a status, or nothing at all. */
function network(site: number | "nothing", cdn: "answers" | "nothing" = "nothing") {
    return async (url: string): Promise<Response> => {
        const answer = url === PROBE ? (cdn === "answers" ? 200 : "nothing") : site;
        if (answer === "nothing") throw new TypeError("Failed to fetch");
        return new Response(null, { status: answer });
    };
}

test("nginx answering 502 to 504 means the server is down", async () => {
    for (const status of [502, 503, 504]) {
        expect(await diagnose(PROBE, network(status, "answers"), true)).toBe("down");
    }
});

test("no answer from the site: the CDN tells unreachable from offline", async () => {
    expect(await diagnose(PROBE, network("nothing", "answers"), true)).toBe("unreachable");
    expect(await diagnose(PROBE, network("nothing", "nothing"), true)).toBe("offline");
});

test("without a CDN to ask, the browser's online flag decides", async () => {
    expect(await diagnose(null, network("nothing"), true)).toBe("unreachable");
    expect(await diagnose(null, network("nothing"), false)).toBe("offline");
});

test("the site answering after all means the socket is on its way back", async () => {
    expect(await diagnose(PROBE, network(200), true)).toBe("up");
});

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;
let port = 0;

const start = () => startServer({ port, db: database.db, storage: null, discord: fakeDiscord.login });

beforeAll(async () => {
    database = await createTestDatabase();
    server = start();
    port = server.port ?? 0;
    view = new Bun.WebView({ width: 1280, height: 800 });
}, 15_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 10_000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

const toastText = `document.querySelector("#toaster li")?.textContent ?? ""`;

// Its return is checked on the build (production.test.ts): here, the dev server's hot reload
// client reloads the page when the server comes back.
test("the page says when its server is gone, once it lasts, and why", async () => {
    await view.navigate(new URL("/pathfinder/spells", server.url).href);
    await waitFor(`document.title === "Spells · numsgil.co"`);
    await server.stop(true);
    // Not at once (a restart passes unnoticed), then the cause: no CDN here, and the browser online.
    await Bun.sleep(1000);
    expect(await view.evaluate(toastText)).toBe("");
    await waitFor(`(${toastText}).includes("numsgil.co can't be reached. Reconnecting…")`);
    server = start();
}, 30_000);
