import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";

// The design system's Lightbox on /styleguide: opening, moving through the pictures (keys,
// arrows, swipes), the info panel beside the picture or under it, and touches kept from
// pinching.

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    view = new Bun.WebView({ width: 1280, height: 900 });
    await view.navigate(new URL("/styleguide", server.url).href);
    await waitFor("!!document.querySelector('#sg-lightbox-0')", view);
});

afterAll(async () => {
    view.close();
    await server.stop(true);
    await database.drop();
});

async function waitFor(script: string, on: Bun.WebView, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await on.evaluate(script)) return;
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

const isOpen = "document.querySelector('#sg-lightbox').matches(':modal')";
const shownAlt = "document.querySelector('#sg-lightbox img')?.alt";
const shows = (alt: string) => `${shownAlt} === ${JSON.stringify(alt)}`;

async function open(on: Bun.WebView, index = 0) {
    await on.scrollTo(`#sg-lightbox-${index}`);
    await on.click(`#sg-lightbox-${index}`);
    await waitFor(isOpen, on);
}

test("opens on the picture clicked; keys and arrows move through them, round; Escape closes", async () => {
    await open(view, 1);
    await waitFor(shows("The goblin at 512 px"), view);
    await view.press("ArrowRight");
    await waitFor(shows("The goblin on its app icon's ground"), view);
    await view.press("ArrowRight");
    await waitFor(shows("The goblin, drawn"), view);
    await view.click("#sg-lightbox [data-lightbox='previous']");
    await waitFor(shows("The goblin on its app icon's ground"), view);
    // That one has no full size.
    expect(await view.evaluate("!!document.querySelector('#sg-lightbox [data-lightbox=full]')")).toBe(false);
    await view.press("Escape");
    await waitFor(`!(${isOpen})`, view);
});

test("a swipe moves to the next picture; touches cannot pinch", async () => {
    await open(view, 0);
    expect(await view.evaluate("getComputedStyle(document.querySelector('#sg-lightbox')).touchAction")).toBe("none");
    const full = "document.querySelector('#sg-lightbox [data-lightbox=full]')";
    expect(await view.evaluate(`${full}.target === '_blank' && ${full}.rel === 'noopener'`)).toBe(true);
    await view.evaluate(`(() => {
        const stage = document.querySelector('#sg-lightbox img').parentElement;
        const at = (type, x) => stage.dispatchEvent(new PointerEvent(type, {
            pointerId: 7, isPrimary: true, clientX: x, clientY: 400, bubbles: true }));
        at('pointerdown', 700);
        at('pointerup', 500);
        return true;
    })()`);
    await waitFor(shows("The goblin at 512 px"), view);
    await view.press("Escape");
    await waitFor(`!(${isOpen})`, view);
});

test("ⓘ shows the panel beside the picture on a wide screen, under it on a phone", async () => {
    await open(view, 0);
    await view.click("#sg-lightbox [data-lightbox='info']");
    const panel = "document.querySelector('#sg-lightbox [data-lightbox=panel]')";
    await waitFor(`${panel}?.textContent.includes('The SVG the logo')`, view);
    // Beside: its left edge past the picture's middle, its top at the bar's bottom.
    expect(await view.evaluate(`${panel}.getBoundingClientRect().left > 800`)).toBe(true);
    // It stays open on the next picture.
    await view.press("ArrowRight");
    await waitFor(`${panel}?.textContent.includes('Rendered from the SVG')`, view);
    await view.press("Escape");
    await waitFor(`!(${isOpen})`, view);

    const phone = new Bun.WebView({ width: 390, height: 800 });
    try {
        await phone.navigate(new URL("/styleguide", server.url).href);
        await waitFor("!!document.querySelector('#sg-lightbox-0')", phone);
        await open(phone, 0);
        await phone.click("#sg-lightbox [data-lightbox='info']");
        await waitFor(`!!${panel}`, phone);
        const below = `${panel}.getBoundingClientRect().top >= document.querySelector('#sg-lightbox img').getBoundingClientRect().bottom`;
        await waitFor(below, phone);
        // No arrows on a phone: swipes.
        expect(
            await phone.evaluate(
                "getComputedStyle(document.querySelector('#sg-lightbox [data-lightbox=next]')).display",
            ),
        ).toBe("none");
    } finally {
        phone.close();
    }
}, 30_000);
