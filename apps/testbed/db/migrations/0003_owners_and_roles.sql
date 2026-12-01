-- The same list as ROLES in framework/auth/roles.ts: add a role in both places.
alter table users
    add column role text not null default 'user' check (role in ('user', 'admin'));

-- Todos made before owners existed keep a null owner: only admins see them.
alter table todos
    add column owner_id integer references users (id) on delete set null;
create index todos_owner_id_idx on todos (owner_id);
