-- OAuth grants (auth/oauth/): a client (Claude) acting as a user. A grant is a session of
-- kind 'oauth', so it carries the same user, ends the same ways (expiry, password change,
-- account deletion) and builds the same context; its tokens live in oauth_tokens.
alter table sessions
    add column kind text not null default 'browser' check (kind in ('browser', 'oauth')),
    -- The client's id: the URL of its metadata document.
    add column client_id text,
    -- What the consent page showed: the metadata document's host.
    add column client_host text,
    add column scope text,
    -- The canonical URL the grant's tokens are for (RFC 8707); tokens work there only.
    add column resource text,
    add constraint sessions_oauth_fields check (
        kind = 'browser' or (client_id is not null and client_host is not null and scope is not null and resource is not null)
    );

create table oauth_tokens (
    -- The SHA-256 of the token, in hex: the token itself is never stored.
    hash text primary key,
    session_id text not null references sessions (id) on delete cascade,
    kind text not null check (kind in ('access', 'refresh')),
    expires_at timestamptz not null,
    -- A refresh token works once. A spent one is kept a day: if it comes back, someone
    -- copied it, and the grant ends.
    used_at timestamptz,
    created_at timestamptz not null default now()
);
create index oauth_tokens_session_id_idx on oauth_tokens (session_id);
