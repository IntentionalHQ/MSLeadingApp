-- v31: chat notifications set themselves up. No keys to copy by hand.
--
-- Before this, push needed three secret values pasted into Vercel and the
-- same secret pasted into the database. Now:
--   push_secret   the database makes its own random secret (below). The app
--                 reads it from here with the server's master key, so it
--                 never has to be copied anywhere.
--   push_url      where the database calls on each new message.
--   VAPID keys    the app makes them the first time they're needed and keeps
--                 them here (push_save_vapid). Phones get the public half
--                 from /api/push/key.
-- Everything lives in private.app_config (v26), which the website's web API
-- can't see. Only the server's master key can call the two functions below.
--
-- Optional: Vercel env vars NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY
-- and PUSH_WEBHOOK_SECRET still work and win if set.
--
-- Needs v26. Safe to re-run: existing values are never replaced.

insert into private.app_config (key, value) values
  ('push_url', 'https://chclead.com/api/push/chat'),
  ('push_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- What the server needs to send and to check the database's calls.
create or replace function public.push_server_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from private.app_config
  where key in ('push_secret', 'vapid_public_key', 'vapid_private_key');
$$;
revoke all on function public.push_server_config() from public, anon, authenticated;
grant execute on function public.push_server_config() to service_role;

-- Keeps the first VAPID key pair ever saved. If two servers make keys at the
-- same moment, both get back the same (first) pair.
create or replace function public.push_save_vapid(p_public text, p_private text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into private.app_config (key, value) values
    ('vapid_public_key', p_public),
    ('vapid_private_key', p_private)
  on conflict (key) do nothing;
  return push_server_config();
end;
$$;
revoke all on function public.push_save_vapid(text, text) from public, anon, authenticated;
grant execute on function public.push_save_vapid(text, text) to service_role;
