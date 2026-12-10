import { createEffect } from "solid-js";
import { css } from "@/styled-system/css";
import { navigate } from "@/app/router.ts";
import { codeTheme } from "./code-theme.ts";
import { startLiveNote } from "./live-note.ts";
import { noteBlocks } from "./note-blocks.ts";

/**
 * A note's body, as the server rendered it (server/markdown.ts: raw HTML escaped, unsafe
 * addresses dropped, math as MathML), so it can go into the page as HTML. It takes the
 * whole width it is given (no reading width: the user wants notes to use the screen).
 */
export const noteBody = css({
    textStyle: "prose",
    overflowWrap: "anywhere",
    "& > :first-child": { marginBlockStart: "0" },
    "& > :last-child": { marginBlockEnd: "0" },
    "& h1, & h2": { fontSize: "2xl" },
    "& h3": { textStyle: "title", fontSize: "xl", letterSpacing: "normal", textTransform: "none" },
    "& h4, & h5, & h6": { textStyle: "heading" },
    "& p, & ul, & ol, & blockquote, & pre, & table": { marginBlock: "3" },
    "& ul, & ol": { paddingInlineStart: "6" },
    "& ul": { listStyleType: "disc" },
    "& ol": { listStyleType: "decimal" },
    "& li + li": { marginBlockStart: "1" },
    "& blockquote": {
        paddingInlineStart: "4",
        color: "muted",
        borderInlineStartWidth: "thick",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "line",
    },
    "& code": { textStyle: "mono", fontSize: "md" },
    // Its colors: code-theme.ts.
    "& pre": { padding: "3", overflowX: "auto", borderWidth: "thin", borderStyle: "solid" },
    // A table wider than the note scrolls sideways: its cells break between words only, never
    // inside one (the body's `anywhere` would squeeze "State" into "Stat / e").
    "& table": { borderCollapse: "collapse", display: "block", overflowX: "auto" },
    "& th, & td": {
        overflowWrap: "normal",
        paddingBlock: "1",
        paddingInline: "2",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        textAlign: "start",
    },
    "& hr": { borderColor: "line", marginBlock: "6" },
    "& img": { maxWidth: "full", height: "auto" },
    "& math[display=block]": { marginBlock: "3", overflowX: "auto", overflowY: "hidden" },
    // A link to a note that does not exist yet (for editors: following it creates it).
    "& a.wikilink.missing": { color: "muted", textDecorationStyle: "dashed" },
    // A link to a note the reader cannot see: the text only.
    "& .wikilink.unknown": { color: "muted" },
});

/** Links to this site open in place, like a <Link>; the others behave as usual. */
function followInPlace(event: MouseEvent) {
    if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
    ) {
        return;
    }
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    const href = link?.getAttribute("href");
    if (!href || !href.startsWith("/") || href.startsWith("//")) {
        return;
    }
    event.preventDefault();
    // The server only writes links to this app's own pages.
    navigate(href as Parameters<typeof navigate>[0]);
}

/** A note whose controls work: what live-note.ts needs, and something new each time the note is fetched again. */
export interface LiveNote {
    spaceId: string;
    noteId: string;
    /** Changes when the note is fetched again, so the controls restart on what the server now says. */
    fetched: unknown;
}

/**
 * The body's HTML. With `live`, its ```controls work (live-note.ts); without (Preview,
 * History, a space's description), they stay as the server rendered them: disabled.
 */
export function NoteBody(props: { html: string; id?: string; live?: LiveNote }) {
    let element: HTMLDivElement | undefined;
    createEffect(
        () => ({ html: props.html, live: props.live, fetched: props.live?.fetched }),
        ({ live }) => (element && live ? startLiveNote(element, live.spaceId, live.noteId) : undefined),
    );
    return (
        <div
            ref={element}
            id={props.id}
            class={`${noteBody} ${noteBlocks} ${codeTheme}`}
            innerHTML={props.html}
            onClick={followInPlace}
        />
    );
}
