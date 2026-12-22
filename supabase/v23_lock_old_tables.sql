-- v23: lock the older tables to signed-in, approved people.
-- Run only once sign-in is live on `main` (ms-leading-app.vercel.app):
-- before that, the live site reads and writes with no login and would break.
--
-- What it does: every older table (Sundays, teams, cards, games, question
-- banks...) is currently open to anyone holding the public "anon" key. This
-- swaps each table's open "_allow_all" rule for one that only lets APPROVED,
-- signed-in people in. After this, archiving or deleting an account cuts that
-- person off from all data, not just chat and accounts.
--
-- One exception: REQUESTED (pending) people may READ the two tables the
-- view-only Plans pages use (itineraries, itinerary_sections). Nothing else,
-- and no writes.
--
-- AFTER THIS RUNS: every NEW table needs an approved-only policy like the
-- ones below, never the old "for all to anon ... using (true)" pattern.
--
-- Needs v22_accounts_chat.sql (it defines is_approved()). Safe to re-run.
--
-- The keep-alive job (.github/workflows/supabase-keepalive.yml) can no longer
-- read a table without a login, so it calls is_approved() instead: anyone may
-- call it, it answers false, and it still wakes the database.

-- Signed up at all: approved, or requested and waiting (view-only).
create or replace function public.is_signed_up() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status in ('pending', 'approved'));
$$;

do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public' and tablename not in ('profiles', 'chat_messages',
      -- Tables from v24 on have their own, stricter rules. A blanket
      -- "approved may do anything" rule here would be OR'ed with them and
      -- cancel them (see v32_audit_fixes.sql), so a re-run must skip them.
      'events', 'event_reminders_sent', 'push_subscriptions', 'chat_reads', 'feature_access',
      'sermon_series', 'sermon_weeks', 'attendance', 'student_care', 'prayer_requests')
  loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists %I on %I;', t || '_allow_all', t);
    execute format('drop policy if exists %I on %I;', t || '_approved_only', t);
    execute format(
      'create policy %I on %I for all to authenticated using (is_approved()) with check (is_approved());',
      t || '_approved_only', t
    );
    execute format('revoke all on %I from anon;', t);
  end loop;
end$$;

-- View-only Plans for requested people: read, nothing more.
drop policy if exists itineraries_signed_up_read on itineraries;
create policy itineraries_signed_up_read on itineraries for select to authenticated using (is_signed_up());

drop policy if exists itinerary_sections_signed_up_read on itinerary_sections;
create policy itinerary_sections_signed_up_read on itinerary_sections for select to authenticated using (is_signed_up());
