import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";

// The design system's Combobox on /styleguide: it opens with its search field focused and its
// whole list, narrows as it is typed in, picks with the keyboard or a click, marks the chosen
// option, and closes on Escape back to its control.

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    view = new Bun.WebView({ width: 1280, height: 900 });
    await view.navigate(new URL("/styleguide", server.url).href);
    await waitFor("!!document.querySelector('#sg-combobox')");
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

const control = "#sg-combobox";
const isOpen = "document.querySelector('#sg-combobox-list').matches(':popover-open')";
const options = `[...document.querySelectorAll('#sg-combobox-options [role=option]')].map((o) => o.dataset.key).join('|')`;
const shown = "document.querySelector('#sg-combobox').textContent.trim()";

async function open() {
    await view.scrollTo(control);
    await view.click(control);
    await waitFor(`${isOpen} && document.activeElement?.id === 'sg-combobox-search'`);
}

test("opens on everything, narrows as typed, picks with the keyboard", async () => {
    await open();
    // The "none" row first (an empty key), then every place.
    await waitFor(`${options} === '|The Salt Marches|Hollowmere|The Ashen Court|Greywater Keep|Thornwick'`);
    await view.type("holl");
    await waitFor(`${options} === 'Hollowmere'`);
    await view.press("Enter");
    await waitFor(`!${isOpen} && ${shown} === 'Hollowmere'`);
});

test("marks the chosen option; Down then Enter moves past it; Escape closes back to the control", async () => {
    await open();
    await waitFor(`${options}.startsWith('|The Salt Marches')`);
    expect(
        await view.evaluate(`document.querySelector('#sg-combobox-options [aria-current=true]')?.dataset.key ?? null`),
    ).toBe("Hollowmere");
    await view.press("ArrowDown");
    await view.press("Enter");
    await waitFor(`!${isOpen} && ${shown} === 'The Salt Marches'`);

    await open();
    await view.press("Escape");
    await waitFor(`!${isOpen} && document.activeElement?.id === 'sg-combobox'`);
    expect(await view.evaluate(shown)).toBe("The Salt Marches");
});

test("a click picks; the none row clears the choice", async () => {
    await open();
    await waitFor(`${options}.includes('Thornwick')`);
    await view.click(`#sg-combobox-options [data-key="Thornwick"]`);
    await waitFor(`!${isOpen} && ${shown} === 'Thornwick'`);

    await open();
    await waitFor(`${options}.startsWith('|')`);
    await view.click(`#sg-combobox-options [data-key=""]`);
    await waitFor(`!${isOpen} && ${shown} === 'No home town'`);
});
