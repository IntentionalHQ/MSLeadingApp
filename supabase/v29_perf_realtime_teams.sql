-- v29 (performance): live team scores over Supabase Realtime.
--
-- The score bar used to ask Supabase for the teams every 2 seconds on every
-- open phone. It now listens on one Realtime connection instead and only
-- re-reads the teams when a score actually changes (with a slow 20-second
-- check as a safety net). For Realtime to send those changes, the `teams`
-- table has to be in the `supabase_realtime` publication. That's all this does.
--
-- Additive and safe to run more than once. Realtime still applies the
-- existing row-level security on `teams` for each signed-in person.
--
-- Note: other sessions may also add v29 files; the number may need
-- adjusting when branches are merged. The order doesn't matter for this one.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'teams'
  ) then
    alter publication supabase_realtime add table teams;
  end if;
end$$;
