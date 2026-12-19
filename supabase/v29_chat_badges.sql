-- v29: unread badges on the app icon, and live "read" across devices.
--
--   chat_unread_for(ids)  how many chat messages each of these people hasn't
--                         read. Only the server (master key) can call it: the
--                         push route (app/api/push/chat) puts each person's
--                         number in their notification so the phone can show
--                         it on the Home Screen icon.
--   chat_reads            Realtime now tells YOUR other devices when you read
--                         the chat, so the Chat tab badge clears everywhere
--                         at once. You can only ever see your own row.
--   push_setup_status()   for Settings → Notifications → "Send a test": is the
--                         database's push address set, and how did its last
--                         few calls go? Server only; never shows the secret.
--
-- Needs v22, v26 and v27. Safe to re-run. If you ever re-run v27, re-run this
-- file afterwards (v27 locks chat_reads, which turns the live update off).

-- ------------------------------------------------ unread counts, for push
-- Same rule as chat_unread() in v27, for many people at once: messages since
-- they last read (or since they were let in), not counting their own.
create or replace function public.chat_unread_for(p_users uuid[])
returns table (user_id uuid, unread integer)
language sql stable security definer set search_path = public as $$
  with who as (
    select u.id,
      coalesce(r.last_read_at, coalesce(p.approved_at, p.requested_at), now()) as since
    from unnest(p_users) as u(id)
    left join chat_reads r on r.user_id = u.id
    left join profiles p on p.id = u.id
  )
  select who.id,
    (select count(*)::int from chat_messages m
      where m.created_at > who.since and m.user_id is distinct from who.id)
  from who;
$$;
revoke all on function public.chat_unread_for(uuid[]) from public, anon, authenticated;
grant execute on function public.chat_unread_for(uuid[]) to service_role;

-- ------------------------------------------ "I read it" reaches my other devices
-- Realtime only sends a change to someone allowed to SELECT that row. Let
-- each person see their own row (and nothing else); writes still only go
-- through mark_chat_read().
grant select on chat_reads to authenticated;
drop policy if exists chat_reads_own on chat_reads;
create policy chat_reads_own on chat_reads for select to authenticated using (user_id = auth.uid());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_reads'
  ) then
    alter publication supabase_realtime add table chat_reads;
  end if;
end$$;

-- ------------------------------------------------------- setup check
-- Is the push address (v26) set, and what happened to the last few calls
-- the database made (pg_net keeps them for about 6 hours)? Never returns
-- the secret, only whether there is one.
create or replace function public.push_setup_status()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  result jsonb;
  recent jsonb := '[]'::jsonb;
begin
  select jsonb_build_object(
    'push_url', (select value from private.app_config where key = 'push_url'),
    'has_secret', exists (select 1 from private.app_config where key = 'push_secret' and value <> ''),
    'pg_net', exists (select 1 from pg_extension where extname = 'pg_net'),
    'trigger', exists (select 1 from pg_trigger where tgname = 'chat_message_push' and not tgisinternal)
  ) into result;
  begin
    execute $q$
      select coalesce(jsonb_agg(r order by r.created desc), '[]'::jsonb) from (
        select created, status_code, timed_out, left(error_msg, 200) as error_msg
        from net._http_response order by created desc limit 5
      ) r
    $q$ into recent;
  exception when others then
    recent := '[]'::jsonb; -- an older pg_net with other column names: skip this part
  end;
  return result || jsonb_build_object('recent', recent);
end;
$$;
revoke all on function public.push_setup_status() from public, anon, authenticated;
grant execute on function public.push_setup_status() to service_role;
