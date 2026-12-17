-- v24: calendar events, bot reminders, and push notifications for chat.
--
--   calendar_events     plain events on the calendar (not Sunday plans):
--                       title, day, optional start/end time, place, notes
--   bot_reminders       a message the bot posts into the group chat at a set
--                       time: once, every day, or every week
--   push_subscriptions  one row per phone/computer that said "yes, notify me"
--
-- How the pieces fit:
--   * Every minute, pg_cron (a timer built into the database) runs
--     send_due_reminders(), which posts any due reminder into chat_messages
--     as the bot.
--   * Every new chat message (from a person or the bot) makes the database
--     call the app's /api/push/chat with pg_net (the database's way of
--     calling a web address). The app then sends a push notification to
--     everyone who turned them on, except whoever sent it.
--
-- Needs v22 (profiles, chat_messages, is_approved()). Safe to re-run.
-- Only approved leaders can see or change any of it (same rule as v23).
--
-- AFTER RUNNING: set the push address and secret (two lines, see the bottom).
-- Until then, chat and reminders work; only the phone notifications are off.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Settings the database needs but the website must never see. The "private"
-- schema is not exposed through Supabase's web API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_config (key text primary key, value text not null);

-- ---------------------------------------------------------- calendar_events
create table if not exists calendar_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  event_date  date not null,
  start_time  text,            -- "18:30" (24-hour); blank = all day
  end_time    text,
  location    text,
  notes       text,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists calendar_events_date_idx on calendar_events (event_date);

alter table calendar_events enable row level security;
drop policy if exists calendar_events_approved_only on calendar_events;
create policy calendar_events_approved_only on calendar_events for all to authenticated
  using (is_approved()) with check (is_approved());
revoke all on calendar_events from anon, authenticated;
grant select, insert, update, delete on calendar_events to authenticated;

-- ------------------------------------------------------------ bot_reminders
create table if not exists bot_reminders (
  id           uuid primary key default gen_random_uuid(),
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  send_at      timestamptz not null,             -- the next time it posts
  repeat       text not null default 'none' check (repeat in ('none', 'daily', 'weekly')),
  tz           text not null default 'America/New_York', -- so "every week at 9 AM" stays 9 AM across daylight saving
  event_id     uuid references calendar_events(id) on delete cascade,
  done         boolean not null default false,   -- a one-time reminder that has posted
  last_sent_at timestamptz,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists bot_reminders_due_idx on bot_reminders (send_at) where not done;

alter table bot_reminders enable row level security;
drop policy if exists bot_reminders_approved_only on bot_reminders;
create policy bot_reminders_approved_only on bot_reminders for all to authenticated
  using (is_approved()) with check (is_approved());
revoke all on bot_reminders from anon, authenticated;
grant select, insert, update, delete on bot_reminders to authenticated;

-- ------------------------------------------------- chat: messages from the bot
alter table chat_messages add column if not exists is_bot boolean not null default false;

-- Same stamp as v22, plus: a message with no signed-in person behind it can
-- only come from the database's own timer or the server's master key (the
-- browser can't insert without a login), so it is the bot's.
create or replace function public.chat_message_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  new.body := btrim(new.body);
  if auth.uid() is null then
    new.user_id := null;
    new.is_bot := true;
    new.sender_name := coalesce(nullif(btrim(new.sender_name), ''), 'CHC Bot');
  else
    new.user_id := auth.uid();
    new.is_bot := false;
    select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into new.sender_name
    from profiles where id = auth.uid();
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------ posting due reminders
create or replace function public.send_due_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r     record;
  step  interval;
  nxt   timestamptz;
  sent  integer := 0;
begin
  for r in
    select * from bot_reminders where not done and send_at <= now()
    order by send_at for update skip locked
  loop
    -- If the database was asleep and woke up hours late, don't post stale
    -- reminders; just move on to the next time.
    if r.send_at > now() - interval '1 hour' then
      insert into chat_messages (body) values (r.body);
      sent := sent + 1;
    end if;

    if r.repeat = 'none' then
      update bot_reminders set done = true, last_sent_at = now() where id = r.id;
    else
      step := case r.repeat when 'daily' then interval '1 day' else interval '7 days' end;
      nxt := r.send_at;
      loop -- step on the local clock, so 9 AM stays 9 AM after the clocks change
        nxt := ((nxt at time zone r.tz) + step) at time zone r.tz;
        exit when nxt > now();
      end loop;
      update bot_reminders set send_at = nxt, last_sent_at = now() where id = r.id;
    end if;
  end loop;
  return sent;
end;
$$;
revoke all on function public.send_due_reminders() from public, anon, authenticated;

-- Run it every minute. (Re-running this file just updates the same job.)
select cron.schedule('send-bot-reminders', '* * * * *', 'select public.send_due_reminders()');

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
