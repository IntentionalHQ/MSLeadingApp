-- v26: push notifications for chat.
--
--   push_subscriptions  one row per phone/computer that said "yes, notify me"
--   chat_messages.is_bot  true for messages the database posts itself (the
--                         "CHC Lead bot" event reminders from v24), so the
--                         chat and notifications can show them as the bot
--
-- How it works: every new chat message (from a person or the bot) makes the
-- database call the app's /api/push/chat with pg_net (the database's way of
-- calling a web address). The app then sends a push notification to every
-- approved leader who turned them on, except whoever sent it.
--
-- Needs v22 (profiles, chat_messages, is_approved()). Works with or without
-- v24. Safe to re-run. Only approved leaders can turn notifications on.
--
-- AFTER RUNNING: set the push address and secret (see the bottom; the real
-- values are in supabase/v26_push_config.local.sql, which is not in git).
-- Until then chat works as always; only the phone notifications are off.

create extension if not exists pg_net with schema extensions;

-- Settings the database needs but the website must never see. The "private"
-- schema is not exposed through Supabase's web API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_config (key text primary key, value text not null);

-- ------------------------------------------------- chat: which posts are the bot's
-- A message with no signed-in person behind it can only come from the
-- database itself or the server's master key (the browser can't post without
-- a login). Its own trigger, so it never fights with chat_message_stamp,
-- which v22 and v24 own.
alter table chat_messages add column if not exists is_bot boolean not null default false;

create or replace function public.chat_message_bot_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.is_bot := auth.uid() is null;
  return new;
end;
$$;
revoke all on function public.chat_message_bot_flag() from public, anon, authenticated;

drop trigger if exists chat_message_bot_flag on chat_messages;
create trigger chat_message_bot_flag before insert on chat_messages
  for each row execute function public.chat_message_bot_flag();

-- ------------------------------------------------------- push subscriptions
create table if not exists push_subscriptions (
  endpoint    text primary key,   -- the phone's unique push address
  user_id     uuid not null references auth.users(id) on delete cascade,
  p256dh      text not null,      -- the phone's keys, so only it can read the notification
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);

-- Only the server (master key) reads this table. Phones add and remove
-- themselves through the two functions below.
alter table push_subscriptions enable row level security;
revoke all on push_subscriptions from anon, authenticated;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_approved() then raise exception 'not allowed'; end if;
  -- A shared phone that someone else turned on now belongs to whoever is signed in.
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300));
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ------------------------------------------ new message -> push notification
create or replace function public.chat_message_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  url    text;
  secret text;
begin
  select value into url    from private.app_config where key = 'push_url';
  select value into secret from private.app_config where key = 'push_secret';
  if url is null or secret is null then return new; end if;
  perform net.http_post(
    url     := url,
    body    := jsonb_build_object('id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  return new; -- a notification problem must never stop a message from sending
end;
$$;
revoke all on function public.chat_message_push() from public, anon, authenticated;

drop trigger if exists chat_message_push on chat_messages;
create trigger chat_message_push after insert on chat_messages
  for each row execute function public.chat_message_push();

-- The push address and secret are set separately, right after this file
-- runs, so the secret never sits in this public repo. The secret must match
-- PUSH_WEBHOOK_SECRET on Vercel:
--   insert into private.app_config (key, value) values
--     ('push_url', 'https://chclead.com/api/push/chat'),
--     ('push_secret', '<PUSH_WEBHOOK_SECRET>')
--   on conflict (key) do update set value = excluded.value;
