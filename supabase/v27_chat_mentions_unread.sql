-- v27: @mentions and unread counts in chat, per account.
--
--   chat_messages.mentions  who a message @mentions (their profile ids).
--                           Worked out by the database from "@Name" in the
--                           text, so nobody can fake a mention list.
--   chat_reads              one row per person: when they last read the chat.
--                           Kept in the database, so it follows the ACCOUNT,
--                           not the phone: read on a laptop, the phone's
--                           badge clears too.
--   chat_unread()           how many messages arrived since I last read
--                           (not counting my own), and how many mention me.
--   mark_chat_read()        "I've read up to now."
--
-- Needs v22 (and v26 for is_bot, which this file doesn't touch). Safe to re-run.

-- --------------------------------------------------------------- mentions
alter table chat_messages add column if not exists mentions uuid[] not null default '{}';

-- Everyone (approved) whose name appears as "@Name" in the text, matched
-- without caring about capitals. The name must end there: "@Jo" doesn't
-- mention "Jordan".
create or replace function public.chat_mentions(p_body text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}')
  from (
    select id, lower(coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1))) as name
    from profiles where status = 'approved'
  ) p
  where p.name <> ''
    and lower(p_body) ~ ('(^|[^[:alnum:]_])@'
      || regexp_replace(p.name, '([\\.^$|?*+()\[\]{}-])', '\\\1', 'g')
      || '($|[^[:alnum:]_])');
$$;
revoke all on function public.chat_mentions(text) from public, anon, authenticated;

-- Its own trigger, so it never fights with chat_message_stamp (v22/v24) or
-- chat_message_bot_flag (v26). Whatever the browser sent is replaced.
create or replace function public.chat_message_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.mentions := chat_mentions(new.body);
  return new;
end;
$$;
revoke all on function public.chat_message_mentions() from public, anon, authenticated;

drop trigger if exists chat_message_mentions on chat_messages;
create trigger chat_message_mentions before insert on chat_messages
  for each row execute function public.chat_message_mentions();

-- ---------------------------------------------------------------- reads
create table if not exists chat_reads (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now()
);

-- Nobody touches the table directly; only the two functions below, which
-- only ever read or move YOUR row.
alter table chat_reads enable row level security;
revoke all on chat_reads from anon, authenticated;

create or replace function public.mark_chat_read() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_approved() then return; end if;
  insert into chat_reads (user_id, last_read_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_read_at = greatest(chat_reads.last_read_at, excluded.last_read_at);
end;
$$;

-- Someone who has never opened the chat counts from when they were let in,
-- so a new leader isn't greeted with months of "unread".
create or replace function public.chat_unread()
returns table (unread integer, mentions integer, last_read_at timestamptz)
language sql stable security definer set search_path = public as $$
  with me as (
    select coalesce(
      (select r.last_read_at from chat_reads r where r.user_id = auth.uid()),
      (select coalesce(p.approved_at, p.requested_at) from profiles p where p.id = auth.uid()),
      now()) as since
  )
  select
    count(*)::int,
    count(*) filter (where auth.uid() = any (m.mentions))::int,
    (select since from me)
  from chat_messages m, me
  where is_approved()
    and m.created_at > me.since
    and m.user_id is distinct from auth.uid();
$$;

revoke all on function public.mark_chat_read() from public, anon;
revoke all on function public.chat_unread() from public, anon;
grant execute on function public.mark_chat_read() to authenticated;
grant execute on function public.chat_unread() to authenticated;
