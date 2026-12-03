-- History: every state a note was saved in, newest last. A full copy each time (notes are
-- small text); the editor compares versions when shown. Not tied to `notes` by a foreign
-- key: a deleted note's versions stay while it is in the trash, and restoring it starts
-- from its last one.
create table note_versions (
    note_id ulid not null,
    -- 1 for the note as created, then one more per change.
    version integer not null check (version > 0),
    space_id ulid not null references spaces (id) on delete cascade,
    title text not null,
    body text not null,
    tags text[] not null,
    properties jsonb not null,
    parent_id ulid,
    visibility text not null,
    portrait_id ulid,
    -- create, save, rename (links rewritten after another note's rename), restore (an
    -- older version brought back), untrash (back from the trash).
    reason text not null check (reason in ('create', 'save', 'rename', 'restore', 'untrash')),
    saved_by integer references users (id) on delete set null,
    saved_at timestamptz not null default now(),
    primary key (note_id, version)
);
create index note_versions_space_id_idx on note_versions (space_id);

-- The version a note is at: its latest row in note_versions. The editor sends the one it
-- opened, so a save over someone else's newer save is refused rather than lost.
alter table notes add column version integer not null default 1;

-- Every note so far starts its history as it is now.
insert into note_versions (note_id, version, space_id, title, body, tags, properties, parent_id, visibility, portrait_id, reason, saved_at)
select id, 1, space_id, title, body, tags, properties, parent_id, visibility, portrait_id, 'create', updated_at
from notes;

-- Deleted notes, kept 30 days (a daily sweep empties older ones). Their content is their
-- last version; this keeps what a version does not: who it was shared with, and when and
-- by whom it was deleted.
create table note_trash (
    note_id ulid primary key,
    space_id ulid not null references spaces (id) on delete cascade,
    title text not null,
    shared_with integer[] not null default '{}',
    deleted_by integer references users (id) on delete set null,
    deleted_at timestamptz not null default now()
);
create index note_trash_space_id_idx on note_trash (space_id);
