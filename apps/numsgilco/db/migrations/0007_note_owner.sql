-- Who created a note: its owner, which queries show as `file.owner`. Kept on the note (and
-- in the trash) rather than read from its first version, which compacting the history drops.
alter table notes add column created_by integer references users (id) on delete set null;
alter table note_trash add column created_by integer references users (id) on delete set null;

-- Notes so far: whoever saved their oldest version still kept.
update notes n set created_by = (
    select v.saved_by from note_versions v where v.note_id = n.id order by v.version limit 1
);
