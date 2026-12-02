-- Spaces and notes are identified by ULIDs (server/ulid.ts), made by the server. Collation
-- "C" compares bytes, so ordering by id is ordering by creation time; the time also gives
-- each row its creation date, so there is no created_at column.
create domain ulid as text collate "C" check (value ~ '^[0-7][0-9A-HJKMNP-TV-Z]{25}$');

-- A space: one world, a game design document, a research topic... Everything in it is
-- shared with its members, each with a role.
create table spaces (
    id ulid primary key,
    name text not null check (length(btrim(name)) > 0)
);

-- Who can open a space. owner: everything, members included (exactly one per space).
-- editor: reads and writes every note. reader: reads the notes shared with them.
create table space_members (
    space_id ulid not null references spaces (id) on delete cascade,
    user_id integer not null references users (id) on delete cascade,
    role text not null check (role in ('owner', 'editor', 'reader')),
    primary key (space_id, user_id)
);
create index space_members_user_id_idx on space_members (user_id);
create unique index space_members_one_owner on space_members (space_id) where role = 'owner';

create table notes (
    id ulid primary key,
    space_id ulid not null references spaces (id) on delete cascade,
    -- In the same space (the composite key). Deleting a parent moves its children to the top.
    parent_id ulid,
    -- Unique in its space regardless of case (notes_title_key): [[links]] find notes by title.
    title text not null check (length(btrim(title)) > 0),
    -- Markdown.
    body text not null default '',
    tags text[] not null default '{}',
    -- Free key/value pairs, in the order written: [{"key": "...", "value": "..."}].
    properties jsonb not null default '[]',
    -- private: owner and editors. members: every member. shared: those in note_shares too.
    visibility text not null default 'private' check (visibility in ('private', 'members', 'shared')),
    updated_at timestamptz not null default now(),
    unique (space_id, id),
    foreign key (space_id, parent_id) references notes (space_id, id) on delete set null (parent_id),
    check (parent_id is null or parent_id <> id)
);
create unique index notes_title_key on notes (space_id, lower(title));
create index notes_parent_id_idx on notes (parent_id);
create index notes_tags_idx on notes using gin (tags);

-- The readers a `shared` note is shared with (owner and editors see every note anyway).
create table note_shares (
    note_id ulid not null references notes (id) on delete cascade,
    user_id integer not null references users (id) on delete cascade,
    primary key (note_id, user_id)
);
create index note_shares_user_id_idx on note_shares (user_id);

-- Every [[link]] in a note's body, recomputed when it is saved. By lowercased title, so a
-- link to a note that does not exist yet starts working once it is written.
create table note_links (
    from_id ulid not null references notes (id) on delete cascade,
    to_title text not null,
    primary key (from_id, to_title)
);
create index note_links_to_title_idx on note_links (to_title);
