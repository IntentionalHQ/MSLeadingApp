-- v22: accounts with approval, and the one group chat.
--
-- Adds two NEW tables and touches nothing that already exists, so the live
-- site (no login yet) keeps working exactly as before.
--
--   profiles       one row per signed-in person: name, role, status
--                  role   = 'user' | 'admin'   (same idea as Scurry It Up)
--                  status = 'pending' (asked, not yet let in)
--                         | 'approved' (can use the app)
--                         | 'archived' (switched off, can be restored)
--   chat_messages  the "MS School Leading" group chat
--
-- Row-level security (database rules checked on every read and write):
--   * Nobody without a login (the "anon" key) can see either table.
--   * Only APPROVED people can read or send chat messages. An archived or
--     pending person is refused by the database itself, even with a valid login.
--   * People can read and rename their own profile. Admins can read everyone's.
--   * Approve / archive / delete happen on the server with the service key
--     (see app/api/accounts), never from the browser.
--
-- Safe to re-run.
--
-- AFTER RUNNING: make the admin (one line, see the note near the bottom).

-- ---------------------------------------------------------------- profiles
create table if not exists profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  full_name    text not null default '',
  role         text not null default 'user' check (role in ('user', 'admin')),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'archived')),
  requested_at timestamptz not null default now(),
  approved_at  timestamptz,
  archived_at  timestamptz
);

-- Helpers the policies use. "security definer" lets them read profiles
-- without tripping over profiles' own rules (which would loop forever).
create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'approved');
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'approved' and role = 'admin');
$$;

alter table profiles enable row level security;

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated
  using (id = auth.uid() or is_admin() or (is_approved() and status = 'approved'));

drop policy if exists profiles_rename_self on profiles;
create policy profiles_rename_self on profiles for update to authenticated
  using (id = auth.uid() and is_approved()) with check (id = auth.uid());

-- Signed-in people may change only their own name; role and status are
-- server-only. No inserts or deletes from the browser at all.
revoke all on profiles from anon, authenticated;
grant select on profiles to authenticated;
grant update (full_name) on profiles to authenticated;

-- Every new login (from the request form, or added by hand in the Supabase
-- dashboard) gets a pending profile automatically.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, lower(coalesce(new.email, '')), coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Everyone already in Supabase today was added by Kennen on purpose:
-- bring them in as approved so nobody is locked out.
insert into profiles (id, email, full_name, status, approved_at)
select u.id, lower(coalesce(u.email, '')), coalesce(u.raw_user_meta_data->>'full_name', ''), 'approved', now()
from auth.users u
on conflict (id) do nothing;

-- The admin is set separately, right after this file runs, so nobody's
-- email sits in this public repo:
--   update profiles set role = 'admin', status = 'approved' where email = '<admin sign-in email>';

-- ----------------------------------------------------------- chat_messages
create table if not exists chat_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete set null,
  sender_name text not null default '',
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_created_at_idx on chat_messages (created_at desc);

-- The sender, their name and the time are filled in by the database, so
-- nobody can post as someone else or backdate a message.
create or replace function public.chat_message_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();
  new.created_at := now();
  new.body := btrim(new.body);
  select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into new.sender_name
  from profiles where id = auth.uid();
  return new;
end;
$$;

drop trigger if exists chat_message_stamp on chat_messages;
create trigger chat_message_stamp before insert on chat_messages
  for each row execute function public.chat_message_stamp();

alter table chat_messages enable row level security;

drop policy if exists chat_read on chat_messages;
create policy chat_read on chat_messages for select to authenticated using (is_approved());

drop policy if exists chat_send on chat_messages;
create policy chat_send on chat_messages for insert to authenticated with check (is_approved());

revoke all on chat_messages from anon, authenticated;
grant select, insert on chat_messages to authenticated;

-- Live updates: Supabase Realtime sends new rows to open chats, still
-- checking chat_read for each person.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
  ) then
    alter publication supabase_realtime add table chat_messages;
  end if;
end$$;
