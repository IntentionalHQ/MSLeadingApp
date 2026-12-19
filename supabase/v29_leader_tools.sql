-- v29: leader tools. Check-in, first-timer follow-up, kid care notes
-- (birthdays, allergies) and prayer requests.
--
-- NUMBERING: other work in progress may also add a v29 file. If so, rename
-- this one to the next free number when merging; nothing inside depends on
-- the number. It needs v22 (is_approved), v23 (students locked) and v28
-- (is_staff, can_use, feature_access) to have run first.
--
--   attendance        one row per kid per day they were here
--                       first_visit      added at the door as a new kid
--                       follow_up_*      someone said hello after their first visit
--   student_care      one row per kid: birthday (month and day, NEVER the year),
--                     allergies, and a short "good to know" note
--   prayer_requests   the leader team's prayer list, marked answered when it is
--
-- Three new switches in Settings → What users can see (feature_access):
--   checkin  Check-in and first-timers       (starts: everyone)
--   care     Kid care notes                   (starts: everyone)
--   prayer   Prayer requests                  (starts: everyone)
--
-- Row-level security (checked by the database on every read and write):
--   * Nobody without a login sees any of it (anon is revoked).
--   * Pending or archived accounts see none of it (can_use() needs approved).
--   * If the admin marks a part admin-only, only admins and managers can
--     read or change it. The database enforces that, not just the menus.
--   * Prayer requests: anyone allowed can add one; only the person who added
--     it, or an admin/manager, can mark it answered, edit or delete it.
--     The author and time are stamped by the database.
--
-- Adds new tables only. Touches no existing table or row except three new
-- rows in feature_access. Safe to re-run.

-- -------------------------------------------------------- switches
insert into feature_access (key, admin_only) values
  ('checkin', false),
  ('care',    false),
  ('prayer',  false)
on conflict (key) do nothing;

-- ------------------------------------------------------- attendance
create table if not exists attendance (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references students(id) on delete cascade,
  service_date      date not null,
  first_visit       boolean not null default false,
  checked_in_by     uuid references auth.users(id) on delete set null default auth.uid(),
  checked_in_at     timestamptz not null default now(),
  follow_up_done_at timestamptz,
  follow_up_by_name text not null default '' check (char_length(follow_up_by_name) <= 80),
  follow_up_note    text not null default '' check (char_length(follow_up_note) <= 500),
  unique (student_id, service_date)
);
create index if not exists attendance_date_idx on attendance (service_date desc);
create index if not exists attendance_first_visit_idx on attendance (service_date desc) where first_visit;

-- Who checked them in and when come from the database.
create or replace function public.attendance_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.checked_in_by := auth.uid();
  new.checked_in_at := now();
  return new;
end;
$$;

drop trigger if exists attendance_stamp on attendance;
create trigger attendance_stamp before insert on attendance
  for each row execute function public.attendance_stamp();

alter table attendance enable row level security;

drop policy if exists attendance_read   on attendance;
drop policy if exists attendance_add    on attendance;
drop policy if exists attendance_change on attendance;
drop policy if exists attendance_remove on attendance;
create policy attendance_read   on attendance for select to authenticated using (can_use('checkin'));
create policy attendance_add    on attendance for insert to authenticated with check (can_use('checkin'));
create policy attendance_change on attendance for update to authenticated using (can_use('checkin')) with check (can_use('checkin'));
create policy attendance_remove on attendance for delete to authenticated using (can_use('checkin'));

revoke all on attendance from anon, authenticated;
grant select, insert, update, delete on attendance to authenticated;

-- Two leaders checking kids in on two phones see each other's taps.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance'
  ) then
    alter publication supabase_realtime add table attendance;
  end if;
end$$;

-- ----------------------------------------------------- student_care
create table if not exists student_care (
  student_id  uuid primary key references students(id) on delete cascade,
  birth_month smallint check (birth_month between 1 and 12),
  birth_day   smallint check (birth_day between 1 and 31),
  allergies   text not null default '' check (char_length(allergies) <= 300),
  notes       text not null default '' check (char_length(notes) <= 1000),
  updated_by  uuid references auth.users(id) on delete set null default auth.uid(),
  updated_at  timestamptz not null default now(),
  check ((birth_month is null) = (birth_day is null))
);

create or replace function public.student_care_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists student_care_stamp on student_care;
create trigger student_care_stamp before insert or update on student_care
  for each row execute function public.student_care_stamp();

alter table student_care enable row level security;

drop policy if exists student_care_read   on student_care;
drop policy if exists student_care_add    on student_care;
drop policy if exists student_care_change on student_care;
drop policy if exists student_care_remove on student_care;
create policy student_care_read   on student_care for select to authenticated using (can_use('care'));
create policy student_care_add    on student_care for insert to authenticated with check (can_use('care'));
create policy student_care_change on student_care for update to authenticated using (can_use('care')) with check (can_use('care'));
create policy student_care_remove on student_care for delete to authenticated using (can_use('care'));

revoke all on student_care from anon, authenticated;
grant select, insert, update, delete on student_care to authenticated;

-- -------------------------------------------------- prayer_requests
create table if not exists prayer_requests (
  id          uuid primary key default gen_random_uuid(),
  body        text not null check (char_length(btrim(body)) between 1 and 1000),
  about       text not null default '' check (char_length(about) <= 80),  -- first name or "the Lees", optional
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  author_name text not null default '',
  created_at  timestamptz not null default now(),
  answered_at timestamptz,
  answer_note text not null default '' check (char_length(answer_note) <= 500)
);
create index if not exists prayer_requests_created_idx on prayer_requests (created_at desc);

-- The author, their name and the time are filled in by the database, so
-- nobody can post as someone else or backdate one.
create or replace function public.prayer_request_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.body := btrim(new.body);
  new.about := btrim(new.about);
  select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into new.author_name
  from profiles where id = auth.uid();
  new.author_name := coalesce(new.author_name, '');
  return new;
end;
$$;

drop trigger if exists prayer_request_stamp on prayer_requests;
create trigger prayer_request_stamp before insert on prayer_requests
  for each row execute function public.prayer_request_stamp();

-- Editing can't change who wrote it or when.
create or replace function public.prayer_request_keep_author() returns trigger
language plpgsql set search_path = public as $$
begin
  new.created_by := old.created_by;
  new.author_name := old.author_name;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists prayer_request_keep_author on prayer_requests;
create trigger prayer_request_keep_author before update on prayer_requests
  for each row execute function public.prayer_request_keep_author();

alter table prayer_requests enable row level security;

drop policy if exists prayer_read   on prayer_requests;
drop policy if exists prayer_add    on prayer_requests;
drop policy if exists prayer_change on prayer_requests;
drop policy if exists prayer_remove on prayer_requests;
create policy prayer_read   on prayer_requests for select to authenticated using (can_use('prayer'));
create policy prayer_add    on prayer_requests for insert to authenticated with check (can_use('prayer'));
create policy prayer_change on prayer_requests for update to authenticated
  using (can_use('prayer') and (created_by = auth.uid() or is_staff()))
  with check (can_use('prayer') and (created_by = auth.uid() or is_staff()));
create policy prayer_remove on prayer_requests for delete to authenticated
  using (can_use('prayer') and (created_by = auth.uid() or is_staff()));

revoke all on prayer_requests from anon, authenticated;
grant select, insert, update, delete on prayer_requests to authenticated;
