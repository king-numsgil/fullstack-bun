-- Images uploaded into a space's notes (portraits, maps...). The bytes are in the Space
-- (server/storage.ts), public, and pages link to `url` (its CDN address in production).
create table files (
    id ulid primary key,
    space_id ulid not null references spaces (id) on delete cascade,
    -- Where it is stored: spaces/<space id>/<file id>.<extension>.
    key text not null unique,
    url text not null,
    -- The name it was uploaded with, for alt text and lists.
    name text not null,
    type text not null,
    size integer not null check (size > 0),
    uploaded_by integer references users (id) on delete set null,
    unique (space_id, id)
);

-- The picture at the top of a note's rail: a file of the same space.
alter table notes add column portrait_id ulid;
alter table notes add foreign key (space_id, portrait_id) references files (space_id, id) on delete set null (portrait_id);
