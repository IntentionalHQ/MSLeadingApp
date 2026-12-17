-- v28: a Manager role, admin switches for what plain users can see, and
-- sermon series planning.
--
--   profiles.role    'user' | 'manager' | 'admin'
--                      admin    everything, plus Accounts and the switches below
--                      manager  sees and edits everything; can't manage accounts
--                      user     sees whatever the admin hasn't marked admin-only
--   feature_access   one row per switchable part of the app:
--                      admin_only = true  → admins and managers only
--   can_use(key)     true when the signed-in person may use that part
--   sermon_series    a run of sermons ("Philippians: Joy", 8 weeks from Jan 4)
--   sermon_weeks     one row per Sunday in a series: date, title, passage, big idea
--
-- Passages are saved as REFERENCES only ("Romans 8:1-17"), never the Bible
-- text itself. A reference isn't copyrighted, so a whole year of planned
-- passages is fine under the ESV and NLT terms (see BIBLE_RULES.md).
--
-- Row-level security:
--   * feature_access: approved people can read it; only admins can change it.
--   * sermons: read by anyone can_use('sermons') allows; added, changed and
--     deleted by admins and managers only.
--
-- Safe to re-run.
--
-- AFTER RUNNING: make your own account admin (one line, see the bottom).

-- ------------------------------------------------------------- roles
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('user', 'manager', 'admin'));

-- Admins and managers: the "staff" who see everything.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'approved' and role in ('admin', 'manager'));
$$;

-- ---------------------------------------------------- feature_access
create table if not exists feature_access (
  key        text primary key check (key ~ '^[a-z_]{1,40}$'),
  admin_only boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Starting point (keep in step with lib/features.ts). Re-running never
-- overwrites a switch the admin already flipped.
insert into feature_access (key, admin_only) values
  ('sermons',   true),
  ('questions', false),
  ('games',     false),
  ('cards',     false),
  ('history',   false)
on conflict (key) do nothing;

alter table feature_access enable row level security;

drop policy if exists feature_access_read   on feature_access;
drop policy if exists feature_access_add    on feature_access;
drop policy if exists feature_access_change on feature_access;
create policy feature_access_read   on feature_access for select to authenticated using (is_approved());
create policy feature_access_add    on feature_access for insert to authenticated with check (is_admin());
create policy feature_access_change on feature_access for update to authenticated using (is_admin()) with check (is_admin());

revoke all on feature_access from anon, authenticated;
grant select, insert, update on feature_access to authenticated;

-- Staff always; approved users unless the admin marked it admin-only.
-- A key with no row counts as open.
create or replace function public.can_use(feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_staff() or (
    is_approved() and not coalesce((select admin_only from feature_access where key = feature), false)
  );
$$;

-- ---------------------------------------------------- sermon_series
create table if not exists sermon_series (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  summary    text not null default '' check (char_length(summary) <= 2000),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists sermon_weeks (
  id         uuid primary key default gen_random_uuid(),
  series_id  uuid not null references sermon_series(id) on delete cascade,
  week_date  date not null,
  title      text not null default '' check (char_length(title) <= 160),
  passage    text not null default '' check (char_length(passage) <= 200),   -- a reference, never the text
  big_idea   text not null default '' check (char_length(big_idea) <= 500),
  speaker    text not null default '' check (char_length(speaker) <= 80),
  notes      text not null default '' check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sermon_weeks_series_idx on sermon_weeks (series_id, week_date);
create index if not exists sermon_weeks_date_idx on sermon_weeks (week_date);

-- Who changed it last isn't tracked; when is.
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists sermon_series_touch on sermon_series;
create trigger sermon_series_touch before update on sermon_series
  for each row execute function public.touch_updated_at();
drop trigger if exists sermon_weeks_touch on sermon_weeks;
create trigger sermon_weeks_touch before update on sermon_weeks
  for each row execute function public.touch_updated_at();

alter table sermon_series enable row level security;
alter table sermon_weeks  enable row level security;

drop policy if exists sermon_series_read   on sermon_series;
drop policy if exists sermon_series_add    on sermon_series;
drop policy if exists sermon_series_change on sermon_series;
drop policy if exists sermon_series_remove on sermon_series;
create policy sermon_series_read   on sermon_series for select to authenticated using (can_use('sermons'));
create policy sermon_series_add    on sermon_series for insert to authenticated with check (is_staff());
create policy sermon_series_change on sermon_series for update to authenticated using (is_staff()) with check (is_staff());
create policy sermon_series_remove on sermon_series for delete to authenticated using (is_staff());

drop policy if exists sermon_weeks_read   on sermon_weeks;
drop policy if exists sermon_weeks_add    on sermon_weeks;
drop policy if exists sermon_weeks_change on sermon_weeks;
drop policy if exists sermon_weeks_remove on sermon_weeks;
create policy sermon_weeks_read   on sermon_weeks for select to authenticated using (can_use('sermons'));
create policy sermon_weeks_add    on sermon_weeks for insert to authenticated with check (is_staff());
create policy sermon_weeks_change on sermon_weeks for update to authenticated using (is_staff()) with check (is_staff());
create policy sermon_weeks_remove on sermon_weeks for delete to authenticated using (is_staff());

revoke all on sermon_series, sermon_weeks from anon, authenticated;
grant select, insert, update, delete on sermon_series, sermon_weeks to authenticated;

-- ------------------------------------------------------ make the admin
-- Set separately, right after this file runs, so nobody's email sits in
-- this public repo:
--   update profiles set role = 'admin', status = 'approved' where email = '<your sign-in email>';
