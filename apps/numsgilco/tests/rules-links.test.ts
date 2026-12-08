// Links from notes to the rules ([[spell:Fireball]]) and embeds of them (![[spell:Fireball]]):
// server/rules/links.ts loads the entries, server/markdown.ts draws them; render_note shows an
// embed's text. On the small codex (rules-codex.ts).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { rulesTarget } from "@/app/markdown/rules-links.ts";
import { linkedTitles } from "@/server/markdown.ts";
import { importRules } from "@/server/rules/import.ts";
import { buildRows } from "@/server/rules/rows.ts";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";
import { smallCodex } from "./rules-codex.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let spaceId: string;

beforeAll(async () => {
    database = await createTestDatabase();
    await importRules(database.db, buildRows(smallCodex()).rows);
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    owner = await signUp(server.url);
    spaceId = ((await (await call(server.url, owner, "spaces.create", { name: "Campaign" })).json()) as { id: string })
        .id;
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

async function preview(body: string): Promise<string> {
    const response = await call(server.url, owner, "notes.preview", { spaceId, body });
    expect(response.status).toBe(200);
    return (await response.json()) as string;
}

async function tool(name: string, input: unknown): Promise<string> {
    const response = await call(server.url, owner, `fs.${name}`, input);
    if (!response.ok) throw new Error(`fs.${name}: ${response.status} ${await response.text()}`);
    return ((await response.json()) as { text: string }).text;
}

test("rulesTarget: a known kind and a name; anything else is not the rules", () => {
    expect(rulesTarget("spell:Fireball")).toEqual({ kind: "spell", name: "Fireball" });
    expect(rulesTarget(" Feat : Weapon Focus ")).toEqual({ kind: "feat", name: "Weapon Focus" });
    expect(rulesTarget("class:wizard")).toBeNull();
    expect(rulesTarget("spell:")).toBeNull();
    expect(rulesTarget("Fireball")).toBeNull();
    // Links to the rules are not links to notes.
    expect(linkedTitles("[[Fireball]] [[spell:Fireball]] ![[feat:Weapon Focus]]")).toEqual(["Fireball"]);
});

test("links: by key or by name, any case; the entry's name unless labelled; unknown ones unlinked", async () => {
    const html = await preview(
        [
            "[[spell:fireball]], [[spell:FIREBALL|the big one]], [[spell:Elemental Body IV]],",
            "[[feat:weapon-focus]], [[spell:Nothing Here]], [[class:wizard]], `[[spell:gate]]`",
        ].join("\n"),
    );
    expect(html).toContain('<a href="/pathfinder/spells/spell:fireball" class="wikilink rules">Fireball</a>');
    expect(html).toContain('<a href="/pathfinder/spells/spell:fireball" class="wikilink rules">the big one</a>');
    expect(html).toContain(
        '<a href="/pathfinder/spells/spell:elemental-body-iv" class="wikilink rules">Elemental Body IV</a>',
    );
    expect(html).toContain('<a href="/pathfinder/feats/feat:weapon-focus" class="wikilink rules">Weapon Focus</a>');
    expect(html).toContain('<span class="wikilink unknown">spell:Nothing Here</span>');
    expect(html).toContain('<span class="wikilink unknown">class:wizard</span>');
    // Code stays as written.
    expect(html).toContain("<code>[[spell:gate]]</code>");
});

test("embeds: alone on a line, the whole entry (in a callout too); inside a sentence, a link", async () => {
    const html = await preview(
        [
            "![[spell:Fireball]]",
            "",
            "> [!note] Feats",
            "> ![[feat:Weapon Focus]]",
            "",
            "Cast ![[spell:gate|Gate]] when it matters. ![[spell:Nothing Here]]",
        ].join("\n"),
    );
    // The spell: its name linking to its page, its kind, its facts, its text, its source.
    expect(html).toContain(
        '<aside class="rules-embed" data-kind="spell"><header><a class="rules-embed-name" href="/pathfinder/spells/spell:fireball">Fireball</a><span class="rules-embed-meta">Evocation [fire]</span></header>',
    );
    // Every list it is on, classes first.
    expect(html).toContain(
        "<dt>Level</dt><dd>Summoner (Unchained) 3, Wizard 3, Air 3 (domain), Arcane 3 (bloodline), Arcane (Bloodrager) 2 (bloodline), Elements 3 (patron), Flame 3 (mystery), Flame 4 (mystery)</dd>",
    );
    expect(html).toContain("<dt>Casting time</dt><dd>1 standard action</dd>");
    expect(html).toContain("<p>Fireball's text.</p>");
    expect(html).toContain('<p class="rules-embed-source">Core Rulebook</p>');
    // The feat, inside the callout.
    expect(html).toMatch(/class="callout[^>]*>[\s\S]*<aside class="rules-embed" data-kind="feat">[\s\S]*Weapon Focus/);
    expect(html).toContain('<p class="rules-embed-label">Benefit</p><p>Benefit.</p>');
    // Inline: a link, labelled.
    expect(html).toContain(
        'Cast <a href="/pathfinder/spells/spell:gate" class="wikilink rules">Gate</a> when it matters.',
    );
    expect(html).toContain('<span class="wikilink unknown">spell:Nothing Here</span>');
});

test("render_note: an embed alone on its line becomes the entry's text, quoted in a callout", async () => {
    await tool("write_file", {
        path: "/Campaign/Spells.md",
        content: [
            "---",
            "visibility: members",
            "---",
            "![[spell:Fireball]]",
            "",
            "> [!note] Feats",
            "> ![[feat:Weapon Focus]]",
            "",
            "See ![[spell:gate|Gate]] and [[spell:fireball]].",
        ].join("\n"),
    });
    // read_file has the note as written.
    expect(await tool("read_file", { path: "/Campaign/Spells.md" })).toContain("![[spell:Fireball]]");
    expect(await tool("render_note", { path: "/Campaign/Spells.md" })).toBe(
        [
            "**Fireball** (spell; Evocation [fire])",
            "Level: Summoner (Unchained) 3, Wizard 3, Air 3 (domain), Arcane 3 (bloodline), Arcane (Bloodrager) 2 (bloodline), Elements 3 (patron), Flame 3 (mystery), Flame 4 (mystery)",
            "Casting time: 1 standard action",
            "Components: V, S",
            "Range: long",
            "Area: 20-ft.-radius spread (S)",
            "Duration: instantaneous",
            "Spell resistance: yes",
            "",
            "Fireball's text.",
            "",
            "**Note**",
            "| a | b |",
            "",
            "> [!note] Feats",
            "> **Weapon Focus** (feat; Combat)",
            ">",
            "> **Benefit**",
            "> Benefit.",
            ">",
            "> **Special**",
            "> You can gain this feat multiple times.",
            "",
            "See [[spell:gate|Gate]] and [[spell:fireball]].",
        ].join("\n"),
    );
});

test("a title cannot hold a colon: it would read as a link to the rules", async () => {
    const response = await call(server.url, owner, "notes.create", {
        spaceId,
        fields: {
            title: "spell:Fireball",
            body: "",
            parentId: null,
            tags: [],
            properties: [],
            visibility: "members",
            sharedWith: [],
        },
    });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("A title cannot contain [ ] | # : / or \\\\");
});
