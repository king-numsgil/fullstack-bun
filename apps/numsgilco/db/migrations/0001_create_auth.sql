create table users (
    id integer generated always as identity primary key,
    -- Shown as typed; unique regardless of case (users_username_key).
    username text not null,
    -- The same list as ROLES in framework/auth/roles.ts: add a role in both places.
    -- Site-wide only: what someone may do in a space is space_members.role.
    role text not null default 'user' check (role in ('user', 'admin')),
    created_at timestamptz not null default now()
);
create unique index users_username_key on users (lower(username));

-- One way to log in. OAuth accounts will get a table of their own next to it.
create table passwords (
    user_id integer primary key references users (id) on delete cascade,
    -- argon2id, from Bun.password.hash
    hash text not null,
    updated_at timestamptz not null default now()
);

create table sessions (
    -- The SHA-256 of the cookie's token, in hex: the token itself is never stored.
    id text primary key,
    user_id integer not null references users (id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
);
create index sessions_user_id_idx on sessions (user_id);
