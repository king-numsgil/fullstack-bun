// Installing numsgil.co: the manifest and its icons (server/pwa.ts), and the page's
// theme-color following the theme (@numsgil/design's theme.ts). The production build's
// icons are checked in production.test.ts.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { fakeDiscord } from "./auth-helpers.ts";
import { expectInstallable } from "./manifest.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, storage: null, discord: fakeDiscord.login });
    view = new Bun.WebView({ width: 1280, height: 800 });
}, 15_000);

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

test("the manifest names its icons, and they are served", async () => {
    await expectInstallable(server.url.href.replace(/\/$/, ""));
});

test("Chrome finds the manifest the page links, and reports it as installable", async () => {
    await view.navigate(new URL("/pathfinder/spells", server.url).href);
    await waitFor(`document.title === "Spells · numsgil.co"`);
    // main.tsx adds the link after the HTML: Chrome must still read it.
    const manifest = (await view.cdp("Page.getAppManifest", {})) as { url: string; errors: unknown[] };
    expect(manifest.url).toBe(new URL("/manifest.webmanifest", server.url).href);
    expect(manifest.errors).toEqual([]);
    const installable = (await view.cdp("Page.getInstallabilityErrors", {})) as {
        installabilityErrors: { errorId: string }[];
    };
    // No service worker needed for that (checked 2026-12-10).
    expect(installable.installabilityErrors).toEqual([]);
});

test("the page's theme-color is the bar's, in either theme", async () => {
    await view.navigate(new URL("/pathfinder/spells", server.url).href);
    await waitFor(`document.title === "Spells · numsgil.co"`);
    const themeColor = `document.querySelector("meta[name=theme-color]").content`;
    // The toggle in the bar switches between them.
    for (const [theme, color] of [
        ["light", "#fbfaf1"],
        ["dark", "#162019"],
    ]) {
        await view.evaluate(`(document.querySelector("#theme-toggle").click(), true)`);
        await waitFor(`document.documentElement.dataset.theme === "${theme}" && ${themeColor} === "${color}"`);
    }
    // The meta's color is the bar's (rgb() there, hex here).
    expect(await view.evaluate(`getComputedStyle(document.querySelector("header")).backgroundColor`)).toBe(
        "rgb(22, 32, 25)",
    );
    // A remembered light theme has its color from the start, not the HTML's dark one.
    await view.evaluate(`(localStorage.setItem("theme", "light"), true)`);
    await view.navigate(new URL("/pathfinder/feats", server.url).href);
    await waitFor(`document.title === "Feats · numsgil.co"`);
    expect(await view.evaluate(themeColor)).toBe("#fbfaf1");
    await view.evaluate(`(localStorage.removeItem("theme"), true)`);
});
