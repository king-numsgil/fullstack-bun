-- Logging in through Discord: one Discord account per user, and the other way round.
create table discord_accounts (
    -- Discord's user id (a snowflake, as text): the one thing about the account that
    -- never changes, unlike its username.
    discord_id text primary key,
    user_id integer not null unique references users (id) on delete cascade,
    created_at timestamptz not null default now()
);
