-- v24: calendar events that can repeat forever, and reminders the
-- "CHC Lead bot" posts in the group Chat.
--
--   events                  one row per event or repeating series
--   event_reminders_sent    which reminders went out, so none is posted twice
--   event_on(event, day)    true when the event happens on that day
--   send_event_reminders()  posts any reminder that is due; pg_cron runs it every minute
--
-- Repeat rules (same logic as lib/events.ts, keep the two in step):
--   freq 'none'     one time, on start_date
--   freq 'daily'    every N days
--   freq 'weekly'   every N weeks, on the weekdays listed (0 = Sunday ... 6 = Saturday)
--   freq 'monthly'  every N months, either on the same date (month_mode 'day')
--                   or on the nth weekday of start_date (month_mode 'nth',
--                   nth 1-5, or -1 = the last one, e.g. "last Sunday")
--   freq 'yearly'   every N years on the same date
--   until null      repeats forever
--
-- Times are church time (America/New_York). All-day events remind as if they
-- start at 8:00 AM.
--
-- Row-level security: only APPROVED leaders can see or change events, like
-- every other table since v23. Nobody can read the sent-reminders log or run
-- the sender from the app.
--
-- Safe to re-run.

-- ------------------------------------------------------------------ events
create table if not exists events (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(btrim(title)) between 1 and 120),
  notes            text not null default '' check (char_length(notes) <= 1000),
  start_date       date not null,
  start_time       time,                                  -- null = all day
  duration_minutes int check (duration_minutes is null or duration_minutes between 1 and 1440),
  freq             text not null default 'none' check (freq in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  repeat_every     int  not null default 1 check (repeat_every between 1 and 99),
  weekdays         int[] not null default '{}',           -- weekly only
  month_mode       text not null default 'day' check (month_mode in ('day', 'nth')),
  nth              int  check (nth is null or nth in (-1, 1, 2, 3, 4, 5)),
  until            date,                                  -- null = forever
  remind_minutes   int[] not null default '{}',           -- minutes before the start; 0 = at the start
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table events enable row level security;

drop policy if exists events_read   on events;
drop policy if exists events_add    on events;
drop policy if exists events_change on events;
drop policy if exists events_remove on events;
create policy events_read   on events for select to authenticated using (is_approved());
create policy events_add    on events for insert to authenticated with check (is_approved());
create policy events_change on events for update to authenticated using (is_approved()) with check (is_approved());
create policy events_remove on events for delete to authenticated using (is_approved());

revoke all on events from anon, authenticated;
grant select, insert, update, delete on events to authenticated;

-- ----------------------------------------------------- reminders already sent
create table if not exists event_reminders_sent (
  event_id       uuid not null references events(id) on delete cascade,
  occurs_on      date not null,
  minutes_before int  not null,
  sent_at        timestamptz not null default now(),
  primary key (event_id, occurs_on, minutes_before)
);
alter table event_reminders_sent enable row level security;   -- no policies: the app can't touch it
revoke all on event_reminders_sent from anon, authenticated;

-- ------------------------------------------------------- does it happen on d?
create or replace function public.event_on(e events, d date) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  months int;
begin
  if d < e.start_date or (e.until is not null and d > e.until) then return false; end if;
  case e.freq
    when 'none' then
      return d = e.start_date;
    when 'daily' then
      return (d - e.start_date) % e.repeat_every = 0;
    when 'weekly' then
      if not (extract(dow from d)::int = any (
        case when cardinality(e.weekdays) = 0 then array[extract(dow from e.start_date)::int] else e.weekdays end
      )) then return false; end if;
      -- whole weeks between the Sunday of start_date's week and the Sunday of d's week
      return (((d - extract(dow from d)::int) - (e.start_date - extract(dow from e.start_date)::int)) / 7) % e.repeat_every = 0;
    when 'monthly' then
      months := (extract(year from d)::int - extract(year from e.start_date)::int) * 12
              + extract(month from d)::int - extract(month from e.start_date)::int;
      if months % e.repeat_every <> 0 then return false; end if;
      if e.month_mode = 'day' then
        return extract(day from d) = extract(day from e.start_date);
      end if;
      if extract(dow from d) <> extract(dow from e.start_date) then return false; end if;
      if e.nth = -1 then return extract(month from d + 7) <> extract(month from d); end if;
      return (extract(day from d)::int - 1) / 7 + 1 = coalesce(e.nth, (extract(day from e.start_date)::int - 1) / 7 + 1);
    when 'yearly' then
      return extract(month from d) = extract(month from e.start_date)
         and extract(day from d) = extract(day from e.start_date)
         and (extract(year from d)::int - extract(year from e.start_date)::int) % e.repeat_every = 0;
    else
      return false;
  end case;
end;
$$;

-- ------------------------------------------------ chat: let the bot post
-- Same stamp as v22 for people. When the database itself posts (no login,
-- e.g. the reminder job), keep the name it gives, "CHC Lead bot".
create or replace function public.chat_message_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  new.body := btrim(new.body);
  if auth.uid() is null then
    new.user_id := null;
    new.sender_name := coalesce(nullif(btrim(new.sender_name), ''), 'CHC Lead bot');
    return new;
  end if;
  new.user_id := auth.uid();
  select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into new.sender_name
  from profiles where id = auth.uid();
  return new;
end;
$$;

-- -------------------------------------------------------- the reminder bot
-- Posts every reminder whose time has come in the last 30 minutes and hasn't
-- been posted yet (30 minutes covers a missed run). Returns how many it posted.
create or replace function public.send_event_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  tz        constant text := 'America/New_York';
  local_now timestamp := now() at time zone tz;
  e         events;
  m         int;
  d         date;
  starts    timestamp;
  due       timestamp;
  whenText  text;
  posted    int := 0;
begin
  for e in select * from events where cardinality(remind_minutes) > 0 loop
    foreach m in array e.remind_minutes loop
      for d in
        select g::date from generate_series(
          (local_now + make_interval(mins => m) - interval '1 day')::date::timestamp,
          (local_now + make_interval(mins => m))::date::timestamp,
          interval '1 day') g
      loop
        continue when not event_on(e, d);
        starts := d + coalesce(e.start_time, time '08:00');
        due := starts - make_interval(mins => m);
        continue when due > local_now or due < local_now - interval '30 minutes';

        insert into event_reminders_sent (event_id, occurs_on, minutes_before)
        values (e.id, d, m) on conflict do nothing;
        continue when not found;

        whenText := to_char(d, 'FMDay, Mon FMDD')
          || case when e.start_time is null then '' else ' at ' || to_char(starts, 'FMHH12:MI AM') end;
        insert into chat_messages (user_id, sender_name, body)
        values (null, 'CHC Lead bot',
          'Reminder: ' || e.title || E'\n'
          || case when m = 0 then 'Starting now, ' else '' end || whenText
          || case when btrim(e.notes) = '' then '' else E'\n' || btrim(e.notes) end);
        posted := posted + 1;
      end loop;
    end loop;
  end loop;
  return posted;
end;
$$;

revoke execute on function public.send_event_reminders() from public, anon, authenticated;

-- ------------------------------------------------- run the bot every minute
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'chc-event-reminders') then
    perform cron.unschedule('chc-event-reminders');
  end if;
  perform cron.schedule('chc-event-reminders', '* * * * *', 'select public.send_event_reminders()');
end$$;
