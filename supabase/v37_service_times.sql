-- v37: one plan, several service times.
--
--   itineraries.more_times    start times after the first ("11:00 AM"). The first
--                             stays in start_time, so older app versions still work.
--   summaries.service_start   which service a recap is for (its planned start).
--   summaries.ended_at        when that service was ended. Empty means it hasn't been
--                             (a recap can be written before the end), so this is what
--                             tells every phone the 9:00 is over.
--
-- Only adds columns. Changes and deletes nothing: plans keep their times, saved
-- recaps stay as they are. Adds no table, so v29_mcp_guard.sql needn't be re-run.
-- Safe to re-run.

begin;

alter table public.itineraries add column if not exists more_times text[] not null default '{}';

alter table public.summaries add column if not exists service_start timestamptz;
alter table public.summaries add column if not exists ended_at timestamptz;

-- Two phones ending the same service at once: one recap, not two.
create unique index if not exists summaries_one_per_service
  on public.summaries (itinerary_id, service_start) where service_start is not null;

commit;

-- Tell the API about the new columns straight away.
notify pgrst, 'reload schema';
