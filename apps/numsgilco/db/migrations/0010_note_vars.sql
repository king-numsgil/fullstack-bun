-- The content of each of a note's ```vars blocks, in order, kept in step with its body on
-- every save (saveLinksAndShares), so queries and the browser read a note's values and
-- functions without reading its body. Only parsed in TypeScript: no backfill, as no
-- note had a vars block when this was written (numsgil.co had none, checked 2026-12-09).
alter table notes add column vars text[] not null default '{}';
