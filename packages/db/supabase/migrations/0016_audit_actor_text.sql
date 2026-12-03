-- 0016: audit_log.actor_id was uuid (see 0004); Clerk user ids are text
-- (user_2abc...). Since the 0010 Clerk re-key every audit insert that carries a
-- Clerk actor id has failed with 22P02 (invalid input syntax for type uuid).
-- Retype the column to text so those inserts land.
alter table public.audit_log
  alter column actor_id type text using actor_id::text;

-- 0004 created an UNNAMED index on (actor_id, created_at desc); Postgres
-- auto-names it audit_log_actor_id_created_at_idx. Recreate it (same columns,
-- same order) after the retype so the (actor_id, created_at desc) lookups stay
-- indexed. The retype rebuilds the btree, but we recreate explicitly to keep
-- the definition declarative and idempotent.
drop index if exists public.audit_log_actor_id_created_at_idx;
create index if not exists audit_log_actor_id_created_at_idx
  on public.audit_log (actor_id, created_at desc);
