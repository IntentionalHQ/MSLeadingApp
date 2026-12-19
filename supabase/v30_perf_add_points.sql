-- v30 (performance / correctness): add points to a team in one step.
--
-- Screens used to write `total_score = <the number on my screen> + 1`.
-- Two quick taps, or two phones, could each start from the same old number
-- and one of the points was lost. add_points() logs the score event and does
-- `total_score = total_score + points` inside the database, so every tap
-- counts no matter how many phones are tapping.
--
-- The app keeps working before this runs (it falls back to the old writes),
-- so it doesn't matter whether this or the deploy comes first.
--
-- Additive and safe to run more than once. `security invoker`: it runs as
-- the signed-in person, so the existing approved-only rules on `teams` and
-- `score_events` (v23) still decide who may change scores.
--
-- Note: other sessions may also add v30 files; the number may need adjusting
-- when branches are merged. It only needs `teams` and `score_events`.

create or replace function public.add_points(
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
  new_total int;
begin
  update teams set total_score = total_score + p_points
  where id = p_team_id
  returning total_score into new_total;

  if new_total is null then
    raise exception 'No team with id %', p_team_id using errcode = 'P0002';
  end if;

  insert into score_events (team_id, points, reason, itinerary_id, contest_id)
  values (p_team_id, p_points, p_reason, p_itinerary_id, p_contest_id);

  return new_total;
end;
$$;

revoke all on function public.add_points(uuid, int, text, uuid, uuid) from public, anon;
grant execute on function public.add_points(uuid, int, text, uuid, uuid) to authenticated;
