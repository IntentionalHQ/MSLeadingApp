-- v29: the ChatGPT connector's database guard.
--
-- WHY. The connector signs in through Supabase's OAuth server. The access token
-- ChatGPT receives is an ORDINARY user token with an extra `client_id` claim.
-- Database rules key on auth.uid(), so without this file that token could read
-- and write everything the admin can: chat, accounts, push subscriptions,
-- every question bank, and (once the Bible tab ships) the stored Bible text.
-- That last one matters: BIBLE_RULES.md says no AI may ever be handed ESV text.
--
-- WHAT. A RESTRICTIVE policy ("oauth_clients_blocked") on every table in
-- `public` EXCEPT the few the connector is built for. Restrictive policies are
-- ANDed with the existing ones, so:
--   * the app's own sessions carry no client_id → completely unaffected;
--   * the server's service key skips RLS → unaffected;
--   * a connector token → only the open tables below, with extra limits.
--
-- OPEN TABLES (keep this list in step with lib/mcp/stacks/*.ts "tables";
-- scripts/test-mcp.mjs fails if they disagree):
--   itineraries, itinerary_sections          lesson plans
--   sermon_series, sermon_weeks              sermon series
--   cue_decks, cue_cards                     cue cards
--   questions, gtf_questions, tf_questions,
--   verse_hunt_prompts, game_prompts,
--   pir_questions                            game question banks
-- A connector token on these can never: delete a row, touch a template or a
-- trashed plan or deck, mark a plan "ready", or trash anything.
--
-- `profiles` is readable by a token for ITS OWN row only (the route re-checks
-- the admin role on every call); it is never writable.
--
-- RE-RUN this file after ANY migration that adds a table: a new table is not
-- guarded until it runs. It is safe to re-run. It FAILS LOUDLY if a table in
-- `public` has row security switched off, because a policy can't guard it.
--
-- Run it in the Supabase SQL editor (project for chclead.com). Touches no data.

begin;

do $$
declare
  open_tables text[] := array['itineraries','itinerary_sections','sermon_series','sermon_weeks','cue_decks','cue_cards','questions','gtf_questions','tf_questions','verse_hunt_prompts','game_prompts','pir_questions'];
  t record;
  n int := 0;
  unguarded text;
begin
  -- Fail closed: a table with RLS off can't be guarded by a policy.
  select string_agg(c.relname, ', ') into unguarded
  from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
  where ns.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity;
  if unguarded is not null then
    raise exception 'These tables have row security OFF, so the connector guard cannot cover them: %. Turn it on (alter table ... enable row level security) and re-run.', unguarded;
  end if;

  for t in
    select c.relname as name
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r','p') and c.relrowsecurity
      and c.relname <> 'profiles' and not (c.relname = any (open_tables))
  loop
    execute format('drop policy if exists oauth_clients_blocked on public.%I', t.name);
    execute format(
      'create policy oauth_clients_blocked on public.%I as restrictive for all to authenticated '
      || 'using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)', t.name);
    n := n + 1;
  end loop;
  raise notice 'oauth_clients_blocked applied to % tables', n;
end $$;

-- profiles: a token may read only its own row; never write.
drop policy if exists oauth_clients_blocked on public.profiles;
drop policy if exists oauth_clients_read_self on public.profiles;
drop policy if exists oauth_clients_no_insert on public.profiles;
drop policy if exists oauth_clients_no_update on public.profiles;
drop policy if exists oauth_clients_no_delete on public.profiles;
create policy oauth_clients_read_self on public.profiles as restrictive for select to authenticated
  using ((auth.jwt() ->> 'client_id') is null or id = auth.uid());
create policy oauth_clients_no_insert on public.profiles as restrictive for insert to authenticated
  with check ((auth.jwt() ->> 'client_id') is null);
create policy oauth_clients_no_update on public.profiles as restrictive for update to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);
create policy oauth_clients_no_delete on public.profiles as restrictive for delete to authenticated
  using ((auth.jwt() ->> 'client_id') is null);

-- itineraries (lesson plans): a token may read, add drafts, and edit live
-- non-template plans. Never delete, trash, mark ready, or touch templates.
drop policy if exists oauth_clients_no_delete on public.itineraries;
drop policy if exists oauth_clients_insert on public.itineraries;
drop policy if exists oauth_clients_update on public.itineraries;
create policy oauth_clients_no_delete on public.itineraries as restrictive for delete to authenticated
  using ((auth.jwt() ->> 'client_id') is null);
create policy oauth_clients_insert on public.itineraries as restrictive for insert to authenticated
  with check ((auth.jwt() ->> 'client_id') is null
    or (is_template = false and deleted_at is null and led_at is null and status = 'draft'));
create policy oauth_clients_update on public.itineraries as restrictive for update to authenticated
  using ((auth.jwt() ->> 'client_id') is null or (is_template = false and deleted_at is null))
  with check ((auth.jwt() ->> 'client_id') is null
    or (is_template = false and deleted_at is null and status is distinct from 'ready'));

-- itinerary_sections: no deletes; adds and edits only inside a live non-template plan.
drop policy if exists oauth_clients_no_delete on public.itinerary_sections;
drop policy if exists oauth_clients_insert on public.itinerary_sections;
drop policy if exists oauth_clients_update on public.itinerary_sections;
create policy oauth_clients_no_delete on public.itinerary_sections as restrictive for delete to authenticated
  using ((auth.jwt() ->> 'client_id') is null);
create policy oauth_clients_insert on public.itinerary_sections as restrictive for insert to authenticated
  with check ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.itineraries i where i.id = itinerary_id and i.is_template = false and i.deleted_at is null));
create policy oauth_clients_update on public.itinerary_sections as restrictive for update to authenticated
  using ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.itineraries i where i.id = itinerary_id and i.is_template = false and i.deleted_at is null))
  with check ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.itineraries i where i.id = itinerary_id and i.is_template = false and i.deleted_at is null));

-- No deletes on the other open tables either.
do $$
declare t text;
begin
  foreach t in array array['sermon_series','sermon_weeks','cue_decks','cue_cards','questions','gtf_questions','tf_questions','verse_hunt_prompts','game_prompts','pir_questions'] loop
    execute format('drop policy if exists oauth_clients_no_delete on public.%I', t);
    execute format('create policy oauth_clients_no_delete on public.%I as restrictive for delete to authenticated using ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end $$;

-- cue_decks: a token can add and edit live decks, never trash one or touch a trashed one.
drop policy if exists oauth_clients_insert on public.cue_decks;
drop policy if exists oauth_clients_update on public.cue_decks;
create policy oauth_clients_insert on public.cue_decks as restrictive for insert to authenticated
  with check ((auth.jwt() ->> 'client_id') is null or deleted_at is null);
create policy oauth_clients_update on public.cue_decks as restrictive for update to authenticated
  using ((auth.jwt() ->> 'client_id') is null or deleted_at is null)
  with check ((auth.jwt() ->> 'client_id') is null or deleted_at is null);

-- cue_cards: only inside a live deck.
drop policy if exists oauth_clients_insert on public.cue_cards;
drop policy if exists oauth_clients_update on public.cue_cards;
create policy oauth_clients_insert on public.cue_cards as restrictive for insert to authenticated
  with check ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.cue_decks d where d.id = deck_id and d.deleted_at is null));
create policy oauth_clients_update on public.cue_cards as restrictive for update to authenticated
  using ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.cue_decks d where d.id = deck_id and d.deleted_at is null))
  with check ((auth.jwt() ->> 'client_id') is null or exists (
    select 1 from public.cue_decks d where d.id = deck_id and d.deleted_at is null));

-- ------------------------------------------------------------------------
-- Functions the app calls directly. They run as their owner (SECURITY
-- DEFINER), so the table policies above don't reach them. Each is re-created
-- here, byte for byte the same as v26 / v27, plus one line that refuses a
-- connector token. If you ever change these functions in a later migration,
-- keep the client_id check.
-- ------------------------------------------------------------------------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then raise exception 'not allowed'; end if;
  if not is_approved() then raise exception 'not allowed'; end if;
  -- A shared phone that someone else turned on now belongs to whoever is signed in.
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300));
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions
  where endpoint = p_endpoint and user_id = auth.uid() and (auth.jwt() ->> 'client_id') is null;
$$;

create or replace function public.mark_chat_read() returns void
language plpgsql security definer set search_path = public as $$
begin
  if (auth.jwt() ->> 'client_id') is not null then return; end if;
  if not is_approved() then return; end if;
  insert into chat_reads (user_id, last_read_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_read_at = greatest(chat_reads.last_read_at, excluded.last_read_at);
end;
$$;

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
    and (auth.jwt() ->> 'client_id') is null
    and m.created_at > me.since
    and m.user_id is distinct from auth.uid();
$$;

-- Profile photos (Storage): a connector token may not read, add, change or delete files.
drop policy if exists oauth_clients_blocked on storage.objects;
create policy oauth_clients_blocked on storage.objects as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null) with check ((auth.jwt() ->> 'client_id') is null);

commit;
