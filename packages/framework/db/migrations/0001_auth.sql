-- The framework's auth tables: users, their passwords, and sessions. Apps created these in
-- their own first migrations before the framework owned them, with this same shape, so
-- every statement here leaves an existing table alone.

create table if not exists users (
    id integer generated always as identity primary key,
    -- Shown as typed; unique regardless of case (users_username_key).
    username text not null,
    -- The same list as ROLES in auth/roles.ts: add a role in both places.
    -- Site-wide only: what someone may do inside an app's own objects is the app's.
    role text not null default 'user' check (role in ('user', 'admin')),
    created_at timestamptz not null default now()
);
create unique index if not exists users_username_key on users (lower(username));

-- One way to log in. Other ways (Discord) get a table of their own next to it.
create table if not exists passwords (
    user_id integer primary key references users (id) on delete cascade,
    -- argon2id, from Bun.password.hash
    hash text not null,
    updated_at timestamptz not null default now()
);

create table if not exists sessions (
    -- A browser session: the SHA-256 of the cookie's token, in hex (the token itself is
    -- never stored). An OAuth grant (0002): a random id that no token is derived from.
    id text primary key,
    user_id integer not null references users (id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
);
create index if not exists sessions_user_id_idx on sessions (user_id);
