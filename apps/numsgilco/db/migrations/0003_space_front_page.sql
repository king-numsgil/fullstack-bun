-- The space's front page: a description its owner writes (Markdown, rendered like a note's
-- text), and the notes pinned there by the owner and editors.
alter table spaces add column description text not null default '';

-- When the note was pinned to its space's front page (pins show oldest first), or null.
alter table notes add column pinned_at timestamptz;
