-- MCP tasks (mcp/tasks.ts): tool calls that run in the background while the client polls
-- them (the 2026 tasks extension). Kept here so a restart loses none: a task still working
-- is run again by the next process (`resumeTasks`), with the input it came with and the
-- state its handler saved.
create table mcp_tasks (
    id text primary key,
    tool text not null,
    -- Whose it is (createMcpServer's `tasks.owner`, a session id): only they may read or cancel it.
    owner text not null,
    input jsonb not null,
    -- The handler's own (McpCall.saveState): what it needs to pick up the work again.
    state jsonb,
    status text not null default 'working' check (status in ('working', 'completed', 'cancelled', 'failed')),
    status_message text,
    -- What the call answers, once completed (a tool result).
    result jsonb,
    -- The process running it; another one takes over what a gone process left working.
    runner text not null,
    ttl_ms integer not null,
    poll_interval_ms integer not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    expires_at timestamptz not null
);
create index mcp_tasks_working_idx on mcp_tasks (runner) where status = 'working';
create index mcp_tasks_expires_at_idx on mcp_tasks (expires_at);
