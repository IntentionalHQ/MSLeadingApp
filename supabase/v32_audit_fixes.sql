-- v32 (functional audit, Dec 2026): two database fixes. NOT YET RUN on the
-- live database: run it in the Supabase SQL editor when you're ready.
-- Additive and safe to re-run. Needs v23, v26 and v29_mcp_guard.
--
-- 1. Remove stray "approved may do anything" rules from the newer tables.
--    v23's loop added `<table>_approved_only FOR ALL using (is_approved())`
--    to EVERY public table, and its header says it's safe to re-run. Run
--    after v28/v29, it also hit the newer tables, and because Postgres ORs
--    permissive rules together it quietly cancelled their own checks: any
--    approved plain user could flip the admin-only switches
--    (feature_access), edit or delete other people's prayer requests, write
--    sermon plans, and read kid care notes marked admin-only. Each of these
--    tables has its own rules (v24-v29), so dropping the stray one only
--    puts those back in charge. (v23 itself now skips these tables.)
--
-- 2. Only real push services as notification addresses. save_push_subscription
--    took any web address, and the server POSTs to every saved address on each
--    chat message, so an approved user could make the server call any URL.
--    Same function as v29_mcp_guard (connector check kept), plus the check.

do $$
declare t text;
begin
  foreach t in array array['events', 'event_reminders_sent', 'push_subscriptions', 'chat_reads',
    'feature_access', 'sermon_series', 'sermon_weeks', 'attendance', 'student_care', 'prayer_requests']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_approved_only', t);
    end if;
  end loop;
end$$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'not allowed'; end if;
  if not is_approved() then raise exception 'not allowed'; end if;
  -- Chrome/Android/Edge-on-Android (FCM), Firefox, Safari/iPhone, Edge/Windows.
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/' then
    raise exception 'not a push service address';
  end if;
  -- A shared phone that someone else turned on now belongs to whoever is signed in.
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300));
end;
$$;

-- Checks to run afterwards (read-only):
--
-- a) Nothing open to visitors or "true for everyone" (expect no rows; if
--    there are, v23 hasn't run on this database):
--      select tablename, policyname, roles, qual from pg_policies
--      where schemaname = 'public' and (qual = 'true' or 'anon' = any(roles));
--
-- b) Every table has the ChatGPT connector guard (v29_mcp_guard). If
--    attendance / student_care / prayer_requests show up here, re-run
--    v29_mcp_guard.sql: it only guards tables that existed when it ran.
--      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
--      where n.nspname = 'public' and c.relkind = 'r'
--        and not exists (select 1 from pg_policies p where p.schemaname = 'public'
--                        and p.tablename = c.relname and p.policyname like 'oauth_clients%');
