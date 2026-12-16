import { ChevronDown, ChevronRight, CircleUser, LogIn, LogOut, MessageSquarePlus, Plus } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { createMemo, Errored, For, Loading, Show, type Element as SolidElement } from "solid-js";
import { AppShell, CommandPalette, Logo, Menu, type PaletteGroup, ThemeToggle, Toaster } from "@numsgil/design";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { bareButton, button, menu, sidebarLink } from "@/styled-system/recipes";
import { auth } from "@/app/auth.ts";
import { Link, location, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { galleryFilter, galleryHref, sameFilter, shownFilter, type ShownFilter } from "./_parts/gallery-filter.ts";
import { NewSpaceDialog, openNewSpace } from "./_parts/new-space.tsx";
import { NewProjectDialog, openNewProject } from "./_parts/new-project.tsx";
import { SpaceNotes } from "./_parts/space-notes.tsx";

const styles = {
    brand: css({ display: "flex", alignItems: "center", gap: "1", minWidth: "0" }),
    wordmark: css({
        display: "inline-flex",
        alignItems: "center",
        gap: "2",
        flexShrink: "0",
        fontFamily: "serif",
        fontSize: "xl",
        fontWeight: "semibold",
        color: "fg",
        textDecoration: "none",
        whiteSpace: "nowrap",
    }),
    // On a phone the goblin alone: the name would crowd the scope and the actions.
    wordmarkText: css({ hideBelow: "md" }),
    slash: css({ color: "muted", paddingInline: "1", flexShrink: "0" }),
    // The scope's name gives way (an ellipsis) before the actions do.
    scope: css({ minWidth: "0", maxWidth: "[22rem]", fontSize: "md" }),
    scopeName: css({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }),
    chevron: css({ flexShrink: "0" }),
    scopeLabel: css({ fontSize: "md", fontWeight: "semibold", whiteSpace: "nowrap" }),
    nav: css({ paddingInline: "2", paddingBlock: "3", display: "grid", gap: "0.5" }),
    heading: css({
        textStyle: "label",
        fontSize: "xs",
        color: "muted",
        margin: "0",
        paddingInline: "3",
        paddingBlockEnd: "1",
    }),
    // The menu's Spaces heading, with its "+" at the end of the line.
    spacesHead: css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "2" }),
    add: css({
        display: "inline-grid",
        placeItems: "center",
        width: "5",
        height: "5",
        color: "accent.ink",
        background: "accent",
        transitionProperty: "background",
        transitionDuration: "fast",
        _hover: { background: "accent.deep" },
    }),
    // A filter's count of renders, at the end of its line.
    facetCount: css({ marginInlineStart: "auto", color: "muted", fontSize: "xs" }),
    // A chat project: its name and "+", then its chats.
    group: css({ display: "grid", gap: "0.5", marginBlockStart: "2" }),
    groupHead: css({
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "2",
        paddingInline: "3",
        paddingBlock: "1",
        cursor: "pointer",
        fontSize: "sm",
        fontWeight: "semibold",
    }),
    fold: css({
        display: "inline-flex",
        flexShrink: "0",
        color: "muted",
        transitionProperty: "transform",
        transitionDuration: "fast",
        "details[open] > summary > &": { transform: "rotate(90deg)" },
    }),
    groupName: css({
        flex: "1",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        minWidth: "0",
        color: "fg",
        textDecoration: "none",
        _hover: { textDecoration: "underline" },
        "&[aria-current=page]": { color: "accent" },
    }),
    newChat: css({ flexShrink: "0" }),
    separator: css({
        borderWidth: "[0]",
        borderTopWidth: "thin",
        borderTopStyle: "solid",
        borderTopColor: "line",
        marginBlock: "2",
        width: "full",
    }),
    // Entries that hang under another (characters under Spellbooks), along a guide line.
    children: css({
        display: "grid",
        gap: "0.5",
        marginInlineStart: "3",
        borderInlineStartWidth: "thin",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "line",
    }),
};

type Area = "notes" | "pathfinder" | "gallery" | "chat";

/** Which part of the app the page belongs to: it decides the scope and the sidebar. */
const area = (): Area => {
    const path = location().pathname;
    if (path.startsWith("/pathfinder")) return "pathfinder";
    if (path.startsWith("/chat/")) return "chat";
    return path === "/gallery" || path.startsWith("/gallery/") ? "gallery" : "notes";
};

/** The id of the space the page is in, if any. */
const spaceIdInPath = (): string | null => /^\/spaces\/([0-9A-Z]{26})(\/|$)/.exec(location().pathname)?.[1] ?? null;

/** Literal variants: Panda only generates the CSS of variants it can read. */
const navClass = (active: boolean) => (active ? sidebarLink({ active: true }) : sidebarLink());

/**
 * Where the page is, after the logo: the open space, Pathfinder, or Spaces (the home page).
 * Signed in, it opens a menu of the caller's spaces and Pathfinder; a visitor only ever has
 * Pathfinder, so it is a plain label there (and nothing on the home page).
 */
function Scope() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={null}>
            <Show
                when={me()}
                fallback={
                    <Show when={area() === "pathfinder"}>
                        <span class={styles.slash} aria-hidden="true">
                            /
                        </span>
                        <span class={styles.scopeLabel}>Pathfinder</span>
                    </Show>
                }
            >
                <span class={styles.slash} aria-hidden="true">
                    /
                </span>
                <ScopeMenu />
                <NewSpaceDialog />
            </Show>
        </Loading>
    );
}

function ScopeMenu() {
    const spaces = createLiveQuery(rpc, "spaces.list");
    const m = menu();
    const openSpace = createMemo(() => spaces().find((space) => space.id === spaceIdInPath()) ?? null);
    const current = () =>
        area() === "pathfinder"
            ? "Pathfinder"
            : area() === "gallery"
              ? "Gallery"
              : area() === "chat"
                ? "Chat"
                : (openSpace()?.name ?? "Spaces");
    return (
        <Menu
            id="scope"
            label={`${current()}: switch`}
            class={`${button({ tone: "ghost", size: "sm" })} ${styles.scope}`}
            trigger={
                <>
                    <span id="scope-name" class={styles.scopeName}>
                        {current()}
                    </span>
                    <ChevronDown size={16} class={styles.chevron} aria-hidden="true" />
                </>
            }
        >
            {/* Always in this order: Pathfinder, the Gallery, Chat, then the spaces. */}
            <Link href="/pathfinder/spells" class={m.item} current={area() === "pathfinder"}>
                Pathfinder
            </Link>
            <Link href="/gallery" class={m.item} current={area() === "gallery"}>
                Gallery
            </Link>
            <Link id="scope-chat" href="/chat/settings" class={m.item} current={area() === "chat"}>
                Chat
            </Link>
            <hr class={m.separator} />
            <div class={`${m.heading} ${styles.spacesHead}`}>
                Spaces
                <button
                    id="scope-new-space"
                    type="button"
                    class={`${bareButton()} ${styles.add}`}
                    aria-label="Create a space"
                    title="Create a space"
                    onClick={openNewSpace}
                >
                    <Plus size={14} aria-hidden="true" />
                </button>
            </div>
            <For each={spaces()}>
                {(space) => (
                    <Link href={`/spaces/${space.id}`} class={m.item} current={openSpace()?.id === space.id}>
                        {space.name}
                    </Link>
                )}
            </For>
        </Menu>
    );
}

/** An icon: a menu with who is logged in and Log out; or a link to log in. */
function Account() {
    const me = createLiveQuery(rpc, "auth.me");
    const m = menu();
    return (
        <Loading fallback={null}>
            <Show
                when={me()}
                fallback={
                    <Link
                        id="login-link"
                        href="/login"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label="Log in"
                        title="Log in"
                    >
                        <LogIn size={18} aria-hidden="true" />
                    </Link>
                }
            >
                <Menu
                    id="account"
                    label="Account"
                    align="end"
                    class={button({ tone: "ghost", size: "icon" })}
                    trigger={<CircleUser size={18} aria-hidden="true" />}
                >
                    <div class={m.heading}>Signed in as</div>
                    <div id="whoami" class={css({ paddingInline: "2.5", paddingBlockEnd: "1", fontSize: "sm" })}>
                        {me()?.username}
                    </div>
                    <hr class={m.separator} />
                    <button
                        id="logout"
                        type="button"
                        class={m.item}
                        onClick={async () => {
                            await auth.logout();
                            navigate("/");
                        }}
                    >
                        <LogOut size={16} aria-hidden="true" /> Log out
                    </button>
                </Menu>
            </Show>
        </Loading>
    );
}

/** The command palette's answers, as links. */
async function searchEverything(text: string): Promise<PaletteGroup[]> {
    const found = await rpc.api.search({ text });
    return [
        { title: "Spaces", items: found.spaces.map((space) => ({ href: `/spaces/${space.id}`, label: space.name })) },
        {
            title: "Notes",
            items: found.notes.map((note) => ({
                href: `/spaces/${note.spaceId}/notes/${note.id}`,
                label: note.title,
                hint: note.spaceName,
            })),
        },
        {
            title: "Characters",
            items: found.characters.map((character) => ({
                href: `/pathfinder/characters/${character.id}`,
                label: character.name,
                hint: `${character.className} ${character.level}`,
            })),
        },
        {
            title: "Spells",
            items: found.spells.map((spell) => ({
                href: `/pathfinder/spells/${spell.id}`,
                label: spell.name,
                hint: spell.school ?? undefined,
            })),
        },
        {
            title: "Feats",
            items: found.feats.map((feat) => ({
                href: `/pathfinder/feats/${feat.id}`,
                label: feat.name,
                hint: feat.types.join(", "),
            })),
        },
    ];
}

/** How many recent notes the palette offers before anything is typed. */
const RECENT_NOTES = 6;

/**
 * What the palette offers before anything is typed, for the page's area: inside a space its
 * recent notes and New note there; then the caller's spaces (or characters, in Pathfinder) and
 * the places to go. Plain calls, not live queries: it runs on opening, outside rendering.
 */
async function suggestions(): Promise<PaletteGroup[]> {
    const me = await rpc.api.auth.me();
    const places: PaletteGroup = {
        title: "Go to",
        items: [
            { href: "/pathfinder/spells", label: "Spells" },
            { href: "/pathfinder/feats", label: "Feats" },
            ...(me ? [{ href: "/pathfinder/characters", label: "Spellbooks" }] : []),
            ...(me ? [{ href: "/gallery", label: "Gallery" }] : []),
            ...(me ? [{ href: "/chat/settings", label: "Chat" }] : []),
            ...(me ? [{ href: "/", label: "All spaces" }] : []),
        ],
    };
    if (!me) return [places];
    if (area() === "pathfinder") {
        const characters = await rpc.api.characters.list();
        return [
            {
                title: "Characters",
                items: characters.map((character) => ({
                    href: `/pathfinder/characters/${character.id}`,
                    label: character.name,
                    hint: `${character.className} ${character.level}`,
                })),
            },
            places,
        ];
    }
    const spaces = await rpc.api.spaces.list();
    const spaceGroup: PaletteGroup = {
        title: "Spaces",
        items: spaces.map((space) => ({ href: `/spaces/${space.id}`, label: space.name })),
    };
    const open = spaces.find((space) => space.id === spaceIdInPath());
    if (!open) return [spaceGroup, places];
    const tree = await rpc.api.notes.tree({ spaceId: open.id });
    const recent = [...tree]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, RECENT_NOTES);
    return [
        {
            title: `Recent in ${open.name}`,
            items: [
                ...recent.map((note) => ({ href: `/spaces/${open.id}/notes/${note.id}`, label: note.title })),
                ...(open.role === "reader" ? [] : [{ href: `/spaces/${open.id}/edit/new`, label: "New note" }]),
            ],
        },
        { ...spaceGroup, items: spaceGroup.items.filter((item) => item.href !== `/spaces/${open.id}`) },
        places,
    ];
}

/** Pathfinder's sidebar: the rules, and the caller's characters under Spellbooks. */
function PathfinderLinks() {
    const me = createLiveQuery(rpc, "auth.me");
    const under = (path: string) => location().pathname.startsWith(path);
    return (
        <>
            <Link href="/pathfinder/spells" class={navClass(under("/pathfinder/spells"))}>
                Spells
            </Link>
            <Link href="/pathfinder/feats" class={navClass(under("/pathfinder/feats"))}>
                Feats
            </Link>
            <Link href="/pathfinder/characters" class={navClass(location().pathname === "/pathfinder/characters")}>
                Spellbooks
            </Link>
            <Loading fallback={null}>
                <Show when={me()}>
                    <CharacterLinks />
                </Show>
            </Loading>
        </>
    );
}

function CharacterLinks() {
    const characters = createLiveQuery(rpc, "characters.list");
    return (
        <Show when={characters().length > 0}>
            <div class={styles.children}>
                <For each={characters()}>
                    {(character) => (
                        <Link
                            href={`/pathfinder/characters/${character.id}`}
                            class={navClass(location().pathname.startsWith(`/pathfinder/characters/${character.id}`))}
                        >
                            {character.name}
                        </Link>
                    )}
                </For>
            </div>
        </Show>
    );
}

/** The notes' sidebar: inside a space, its notes; elsewhere, the caller's spaces. */
function NotesLinks() {
    const spaces = createLiveQuery(rpc, "spaces.list");
    const openSpace = createMemo(() => spaces().find((space) => space.id === spaceIdInPath()) ?? null);
    return (
        <Show
            when={openSpace()}
            fallback={
                <>
                    <h2 class={styles.heading}>Spaces</h2>
                    <For each={spaces()}>
                        {(space) => (
                            <Link href={`/spaces/${space.id}`} class={sidebarLink()}>
                                {space.name}
                            </Link>
                        )}
                    </For>
                </>
            }
        >
            {(space) => (
                // A space just left, or a hiccup: the sidebar stays, the page reports it.
                <Errored fallback={null}>
                    <Loading fallback={null}>
                        <SpaceNotes spaceId={space().id} />
                    </Loading>
                </Errored>
            )}
        </Show>
    );
}

/**
 * The Gallery's sidebar: its filters, each with its count of renders. A client link shows all
 * its months; a month link keeps the client shown, and the months are that client's.
 */
function GalleryLinks() {
    const facets = createLiveQuery(rpc, "renders.facets");
    const shown = () => shownFilter(galleryFilter(), facets());
    const total = () => facets().clients.reduce((sum, entry) => sum + entry.renders, 0);
    /** The shown client's months, with their counts. */
    const months = () => {
        const client = shown().client;
        const counts = new Map<string, number>();
        for (const entry of facets().months) {
            if (client === null || entry.client === client) {
                counts.set(entry.month, (counts.get(entry.month) ?? 0) + entry.renders);
            }
        }
        return [...counts].map(([month, renders]) => ({ month, renders }));
    };
    const clientTotal = () => months().reduce((sum, entry) => sum + entry.renders, 0);
    /** A filter's link: marked while it is the one shown. */
    const FilterLink = (props: { filter: ShownFilter; children: SolidElement }) => (
        <Link
            href={galleryHref(props.filter)}
            class={navClass(sameFilter(shown(), props.filter))}
            current={sameFilter(shown(), props.filter)}
        >
            {props.children}
        </Link>
    );
    return (
        <Show when={facets().clients.length > 0}>
            <h2 class={styles.heading}>From</h2>
            <FilterLink filter={{ client: null }}>
                All clients <span class={styles.facetCount}>{total()}</span>
            </FilterLink>
            <For each={facets().clients}>
                {(entry) => (
                    <FilterLink filter={{ client: entry.client }}>
                        {entry.client || "numsgil.co"} <span class={styles.facetCount}>{entry.renders}</span>
                    </FilterLink>
                )}
            </For>
            <h2 class={styles.heading}>Month</h2>
            <FilterLink filter={{ client: shown().client }}>
                All months <span class={styles.facetCount}>{clientTotal()}</span>
            </FilterLink>
            <For each={months()}>
                {(entry) => (
                    <FilterLink filter={{ client: shown().client, month: entry.month }}>
                        {entry.month} <span class={styles.facetCount}>{entry.renders}</span>
                    </FilterLink>
                )}
            </For>
        </Show>
    );
}

/** The id of the chat or project the page shows, if any. */
const chatPart = (kind: "chat" | "project"): string | null => {
    const path = location().pathname;
    const pattern = kind === "chat" ? /^\/chat\/([0-9A-Z]{26})$/ : /^\/chat\/(?:projects|new)\/([0-9A-Z]{26})/;
    return pattern.exec(path)?.[1] ?? null;
};

/**
 * Chat's sidebar: Providers and models, then the projects, each a group of its chats newest
 * first. A project's name opens its settings, its bubble a new chat; the "+" by the heading a
 * new project. The open chat's project starts open.
 */
function ChatLinks() {
    const sidebar = createLiveQuery(rpc, "chat.sidebar");
    const openProject = () => {
        const chatId = chatPart("chat");
        return chatId ? (sidebar().chats.find((chat) => chat.id === chatId)?.projectId ?? null) : chatPart("project");
    };
    return (
        <>
            <Link href="/chat/settings" class={navClass(location().pathname === "/chat/settings")}>
                Providers and models
            </Link>
            <hr class={styles.separator} />
            <div class={`${styles.heading} ${styles.spacesHead}`}>
                Projects
                <button
                    id="sidebar-new-project"
                    type="button"
                    class={`${bareButton()} ${styles.add}`}
                    aria-label="New project"
                    title="New project"
                    onClick={openNewProject}
                >
                    <Plus size={14} aria-hidden="true" />
                </button>
            </div>
            <NewProjectDialog />
            <For each={sidebar().projects} keyed={(project) => project.id}>
                {(project) => {
                    const chats = () => sidebar().chats.filter((chat) => chat.projectId === project().id);
                    return (
                        <details class={styles.group} open={openProject() === project().id} data-project={project().id}>
                            <summary class={styles.groupHead}>
                                {/* The chevron folds the group; the name, filling the row, opens the settings. */}
                                <span class={styles.fold} title="Show or hide its chats">
                                    <ChevronRight size={14} aria-hidden="true" />
                                </span>
                                <Link
                                    href={`/chat/projects/${project().id}`}
                                    class={styles.groupName}
                                    current={location().pathname === `/chat/projects/${project().id}`}
                                >
                                    {project().name}
                                </Link>
                                <Link
                                    href={`/chat/new/${project().id}`}
                                    class={`${button({ tone: "ghost", size: "icon" })} ${styles.newChat}`}
                                    aria-label={`New chat in ${project().name}`}
                                    title="New chat"
                                >
                                    <MessageSquarePlus size={16} aria-hidden="true" />
                                </Link>
                            </summary>
                            <div class={styles.children}>
                                <For each={chats()} keyed={(chat) => chat.id}>
                                    {(chat) => (
                                        <Link
                                            href={`/chat/${chat().id}`}
                                            class={navClass(chatPart("chat") === chat().id)}
                                        >
                                            {chat().title || "New chat"}
                                        </Link>
                                    )}
                                </For>
                            </div>
                        </details>
                    );
                }}
            </For>
        </>
    );
}

/** What the sidebar holds: the area's own content. Visitors only have Pathfinder. */
function Sidebar() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <nav class={styles.nav} aria-label="Main">
            <Loading fallback={null}>
                <Show
                    when={me() && area() === "notes"}
                    fallback={
                        <Show
                            when={me() && area() === "gallery"}
                            fallback={
                                <Show when={me() && area() === "chat"} fallback={<PathfinderLinks />}>
                                    <ChatLinks />
                                </Show>
                            }
                        >
                            <GalleryLinks />
                        </Show>
                    }
                >
                    <NotesLinks />
                </Show>
            </Loading>
        </nav>
    );
}

/** Root layout: the app shell (bar, sidebar) around every page. */
export default function RootLayout() {
    return (
        <>
            {/* The default; a page's own <Title> wins while it is on screen. */}
            <Title>numsgil.co</Title>
            <AppShell
                brand={
                    <div class={styles.brand}>
                        <Link href="/" class={styles.wordmark} aria-label="numsgil.co">
                            {/* The name hides on phones: the label keeps the link named. */}
                            <Logo height={26} />
                            <span class={styles.wordmarkText}>numsgil.co</span>
                        </Link>
                        <Scope />
                    </div>
                }
                actions={
                    <>
                        <CommandPalette
                            search={searchEverything}
                            suggest={suggestions}
                            // Built from the search's ids in searchEverything, on known routes.
                            go={(href) => navigate(href as Parameters<typeof navigate>[0])}
                            placeholder="Spaces, notes, spells, feats…"
                        />
                        <Account />
                        <ThemeToggle />
                    </>
                }
                sidebar={<Sidebar />}
            >
                <Outlet fallback={<p>Loading…</p>} />
            </AppShell>
            {/* Where toast() messages show ("Deleted. Undo"). */}
            <Toaster />
        </>
    );
}
