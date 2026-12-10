-- The notes that were a trashed note's children when it was deleted (they moved to the top),
-- so restoring it (Undo, or the trash page) puts back under it those still at the top.
-- Notes already in the trash keep none: their children stay where they are.
alter table note_trash add column children ulid[] not null default '{}';
