create table todos (
    id integer generated always as identity primary key,
    title text not null check (title <> ''),
    done boolean not null default false,
    created_at timestamptz not null default now()
);
