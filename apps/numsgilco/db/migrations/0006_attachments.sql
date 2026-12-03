-- Any file can be attached to a note, not only images. A text file small enough to show
-- keeps its contents here too: a note embedding it renders it without reading the store
-- (uploads never change, so the copy never goes stale).
alter table files add column text text;
