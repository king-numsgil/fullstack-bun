-- Image generation (TAMS): one row per call, made by its user through an MCP client, with the
-- renders it produced. The Gallery shows them; notes embed one with ![[render:<image id>]].
-- A call that fails is deleted: only working and finished calls are kept.
create table generations (
    id ulid primary key,
    user_id integer not null references users (id) on delete cascade,
    -- The OAuth client that asked: the host of its client_id (claude.ai), as the consent page
    -- names it. Null for a call that came through no grant.
    client_host text,
    prompt text not null,
    negative_prompt text not null default '',
    model text not null,
    -- Everything else sent to TAMS: size, steps, cfg, sampler, clip skip, seed, count,
    -- LoRAs, embeddings, upscale.
    params jsonb not null,
    status text not null default 'working' check (status in ('working', 'done')),
    -- TAMS's job, once submitted: a resumed call polls it rather than paying again.
    tams_job_id text,
    credits numeric,
    created_at timestamptz not null default now(),
    finished_at timestamptz
);
create index generations_user_id_idx on generations (user_id, id desc);

-- A call's renders, on the public bucket: renders/<id>.png and its thumbnail
-- renders/<id>.thumb.webp (at most 512 px on a side). Deleting one leaves the call;
-- deleting the call deletes them all.
create table generation_images (
    id ulid primary key,
    generation_id ulid not null references generations (id) on delete cascade,
    -- Its place in the call (0 to 3).
    position smallint not null check (position between 0 and 3),
    key text not null unique,
    url text not null,
    thumb_key text not null unique,
    thumb_url text not null,
    width integer not null check (width > 0),
    height integer not null check (height > 0),
    size integer not null check (size > 0),
    -- As TAMS reports it; null when it does not.
    seed text,
    unique (generation_id, position)
);
create index generation_images_generation_id_idx on generation_images (generation_id);
