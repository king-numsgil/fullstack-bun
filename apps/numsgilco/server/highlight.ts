// Code colored on the server: Lezer's grammars (the parsers CodeMirror uses) and its class
// highlighter, which wraps each token in `<span class="tok-…">`. The colors are in the
// note's styles (`_parts/note-blocks.ts`), from the design system. A language Lezer has no
// grammar for stays plain text.
import { classHighlighter, highlightCode } from "@lezer/highlight";
import type { Parser } from "@lezer/common";
import { parser as cpp } from "@lezer/cpp";
import { parser as css } from "@lezer/css";
import { parser as html } from "@lezer/html";
import { parser as javascript } from "@lezer/javascript";
import { parser as json } from "@lezer/json";
import { parser as markdown, GFM } from "@lezer/markdown";
import { parser as python } from "@lezer/python";
import { parser as rust } from "@lezer/rust";
import { parser as xml } from "@lezer/xml";
import { parser as yaml } from "@lezer/yaml";
import { escapeHtml } from "./blocks/types.ts";

const typescript = javascript.configure({ dialect: "ts" });

/** Parsers by the names a fence or a file extension gives (lowercase). */
const PARSERS: Record<string, Parser> = {
    js: javascript,
    javascript,
    mjs: javascript,
    cjs: javascript,
    jsx: javascript.configure({ dialect: "jsx" }),
    ts: typescript,
    typescript,
    mts: typescript,
    cts: typescript,
    tsx: javascript.configure({ dialect: "ts jsx" }),
    py: python,
    python,
    json,
    css,
    html,
    htm: html,
    xml,
    svg: xml,
    c: cpp,
    h: cpp,
    cpp,
    "c++": cpp,
    cc: cpp,
    cxx: cpp,
    hpp: cpp,
    glsl: cpp,
    hlsl: cpp,
    cu: cpp,
    rs: rust,
    rust,
    yaml,
    yml: yaml,
    md: markdown.configure(GFM),
    markdown: markdown.configure(GFM),
};

/** The parser for a fence's language or a file's name ("orbit.ts"), if Lezer has one. */
export function parserFor(language: string): Parser | null {
    const name = language.trim().toLowerCase();
    return PARSERS[name] ?? PARSERS[name.slice(name.lastIndexOf(".") + 1)] ?? null;
}

/** `code` as escaped HTML, its tokens in spans when its language has a grammar. */
export function highlight(code: string, language: string): string {
    const parser = parserFor(language);
    if (!parser) return escapeHtml(code);
    let out = "";
    highlightCode(
        code,
        parser.parse(code),
        classHighlighter,
        (text, classes) => {
            out += classes ? `<span class="${classes}">${escapeHtml(text)}</span>` : escapeHtml(text);
        },
        () => {
            out += "\n";
        },
    );
    return out;
}
