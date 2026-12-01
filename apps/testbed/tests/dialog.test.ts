import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { startServer } from "../server.ts";

// The `dialog` recipe on /styleguide: opened, closed and answered by the platform
// (commandfor, closedby, form method="dialog"), with no script of its own.

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    view = new Bun.WebView({ width: 1280, height: 900 });
    await view.navigate(new URL("/styleguide", server.url).href);
    await waitFor("!!document.querySelector('#sg-depose')");
});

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

const opener = "button[commandfor='sg-depose']";
const isModal = "document.querySelector('#sg-depose').matches(':modal')";
const verdictHas = (text: string) =>
    `document.querySelector('#sg-verdict').textContent.includes(${JSON.stringify(text)})`;

async function open() {
    await view.scrollTo(opener);
    await view.click(opener);
    await waitFor(isModal);
}

test("the button opens the dialog as a modal, and its answer comes back", async () => {
    await open();
    await view.click("#sg-depose button[value='depose']");
    await waitFor(`!(${isModal}) && ${verdictHas("Deposed")}`);
});

test("Escape closes it without an answer, even after one was given", async () => {
    await open();
    await view.press("Escape");
    await waitFor(`!(${isModal}) && ${verdictHas("Nothing happened")}`);
});

test("the backdrop dims the page in both themes", async () => {
    await open();
    const backdrop = "getComputedStyle(document.querySelector('#sg-depose'), '::backdrop').backgroundColor";
    await view.evaluate("document.documentElement.dataset.theme = 'light'");
    await waitFor(`${backdrop} === 'rgba(31, 42, 31, 0.45)'`);
    await view.evaluate("document.documentElement.dataset.theme = 'dark'");
    await waitFor(`${backdrop} === 'rgba(5, 9, 6, 0.72)'`);
    expect(await view.evaluate(isModal)).toBe(true);
});
