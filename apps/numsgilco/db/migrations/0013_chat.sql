-- The LLM chat (docs/decisions.md, "LLM chat in numsgil.co"): each user's providers and the
-- models they added, projects (a system prompt, parameters and tools), and chats whose
-- messages form a tree. Everything is its user's own.

-- An OpenAI-compatible provider: a base URL and a key, encrypted with CHAT_SECRET. Removing
-- one deletes its key and leaves its models inactive, so its chats stay readable.
create table chat_providers (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    name text not null,
    -- "zai", "together", "digitalocean", or null for one of the user's own.
    preset text,
    base_url text not null,
    -- 12 bytes of IV, then AES-GCM's output. Null once removed.
    key_cipher bytea,
    -- The key's last 4 characters, all the browser ever sees of it.
    key_hint text not null default '',
    removed_at timestamptz,
    created_at timestamptz not null default now()
);
create index chat_providers_user_id_idx on chat_providers (user_id);

-- A model the user added from a provider, with its parameters and what it can do (set by
-- hand: providers do not say). Removing one only makes it inactive.
create table chat_models (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    provider_id ulid not null references chat_providers (id) on delete cascade,
    -- The provider's id for it.
    model text not null,
    name text not null,
    params jsonb not null default '{}',
    vision boolean not null default false,
    tools boolean not null default false,
    -- Each earlier reply's reasoning goes back to it, unmodified (GLM's preserved thinking).
    send_reasoning boolean not null default false,
    active boolean not null default true,
    created_at timestamptz not null default now(),
    unique (provider_id, model)
);
create index chat_models_user_id_idx on chat_models (user_id);

-- A project: a system prompt (its text, or a note that replaces it, read at each send), the
-- default model, parameters, and each tool off (absent), "on" or "ask".
create table chat_projects (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    name text not null,
    system_prompt text not null default '',
    -- No foreign key: a note in the trash comes back under its id, and a note gone or hidden
    -- leaves the text in its place.
    note_id ulid,
    model_id ulid references chat_models (id),
    params jsonb not null default '{}',
    tools jsonb not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index chat_projects_user_id_idx on chat_projects (user_id);

create table chats (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    project_id ulid not null references chat_projects (id) on delete cascade,
    model_id ulid not null references chat_models (id),
    title text not null default '',
    -- Renamed by hand: never generated again.
    title_set boolean not null default false,
    params jsonb not null default '{}',
    -- The message the chat shows the path to; null while empty.
    current_leaf ulid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index chats_project_id_idx on chats (project_id, updated_at desc);
create index chats_user_id_idx on chats (user_id, updated_at desc);

-- A message: the user's, or a reply whose `steps` are the model's rounds in order (reasoning,
-- text, tool calls and their results). A reply's `content` is its last round's text.
create table chat_messages (
    id ulid primary key,
    chat_id ulid not null references chats (id) on delete cascade,
    parent_id ulid references chat_messages (id) on delete cascade,
    role text not null check (role in ('user', 'assistant')),
    content text not null default '',
    steps jsonb not null default '[]',
    -- What made a reply: its model and the parameters sent.
    model_id ulid references chat_models (id),
    params jsonb,
    usage jsonb,
    status text not null default 'done'
        check (status in ('streaming', 'awaiting_approval', 'done', 'error', 'stopped')),
    error text,
    -- Bumped by every change to the message: the page fetches a body again only when it moved.
    version integer not null default 1,
    created_at timestamptz not null default now(),
    finished_at timestamptz
);
create index chat_messages_chat_id_idx on chat_messages (chat_id, id);
create index chat_messages_parent_id_idx on chat_messages (parent_id);

-- Each user's chat settings: the model that titles chats, and their own prompt for it.
create table chat_settings (
    user_id integer primary key references users (id) on delete cascade,
    title_model_id ulid references chat_models (id),
    title_prompt text not null default ''
);
