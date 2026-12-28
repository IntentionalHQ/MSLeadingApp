-- v36: never count the same score change twice.
-- NOT YET RUN: run it in the Supabase SQL editor when you're ready. Needs v23.
--
-- On bad Wi-Fi the database can save the points while the answer gets lost on
-- the way back. The phone then can't tell, sends the change again, and it
-- used to count twice. The phone now gives every change its own id
-- (safeAddPoints() in lib/supabase.ts). That id is kept on the score event,
-- and a change whose id is already there is not added again: the phone just
-- gets the current total.
--
-- This adds a SECOND add_points(), which needs the id. The one from v30 stays
-- as it is, for phones still on the older app and points they queued without
-- an id. The id comes first and has no default on purpose: that is how the
-- database tells the two apart. (Adding it to the v30 function as an optional
-- extra would make every call without an id match both, and fail.)
--
-- The app works before this runs (it uses the v30 function), so it doesn't
-- matter whether this or the deploy comes first. Changes nothing already
-- saved. Safe to re-run, and safe if v30 is run again afterwards.
--
-- `security invoker`, like v30: it runs as the signed-in person, so the
-- approved-only rules on `teams` and `score_events` (v23) still decide.

alter table public.score_events add column if not exists change_id uuid;

-- Older events have no id; any number of empty ones is allowed.
create unique index if not exists score_events_change_id_key on public.score_events (change_id);

create or replace function public.add_points(
  p_change_id uuid,
  p_team_id uuid,
  p_points int,
  p_reason text default null,
  p_itinerary_id uuid default null,
  p_contest_id uuid default null
) returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  total int;
begin
  if p_change_id is null then
    raise exception 'add_points needs a change id' using errcode = '22004';
  end if;

  select total_score into total from teams where id = p_team_id;
  if total is null then
    raise exception 'No team with id %', p_team_id using errcode = 'P0002';
  end if;

  -- The event goes in first: the unique index is what decides. If the first
  -- try is still being saved when the second arrives, this waits for it.
  insert into score_events (change_id, team_id, points, reason, itinerary_id, contest_id)
  values (p_change_id, p_team_id, p_points, p_reason, p_itinerary_id, p_contest_id)
  on conflict (change_id) do nothing;

  if found then
    update teams set total_score = total_score + p_points
    where id = p_team_id
    returning total_score into total;
  else
    -- Already counted. Read the total again: it may have changed while waiting.
    select total_score into total from teams where id = p_team_id;
  end if;

  return total;
end;
$$;

revoke all on function public.add_points(uuid, uuid, int, text, uuid, uuid) from public, anon;
grant execute on function public.add_points(uuid, uuid, int, text, uuid, uuid) to authenticated;

-- Tell the API about the new function now rather than at its next refresh.
notify pgrst, 'reload schema';
