-- Users' roles moved to the framework's own migrations (framework/0001_auth.sql); this file
-- added the column before the framework owned the auth tables.

-- Todos made before owners existed keep a null owner: only admins see them.
alter table todos
    add column owner_id integer references users (id) on delete set null;
create index todos_owner_id_idx on todos (owner_id);
