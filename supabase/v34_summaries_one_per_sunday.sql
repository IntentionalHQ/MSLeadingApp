-- v34 (review #12): one recap per Sunday, enforced by the database.
-- DO NOT RUN. A Sunday can be led as many times as needed, and each run saves
-- its own recap. This would allow only one, and later groups' recaps would be
-- refused (Lead says so and keeps the earlier one).
--
-- The app already updates a Sunday's recap instead of adding a second one,
-- but two phones finishing at the same moment could still both insert, and
-- the old summary bug left duplicates behind. This adds
-- `unique (itinerary_id)` to summaries.
--
-- It deletes NOTHING. If any Sunday already has more than one recap, it lists
-- them (as NOTICEs, newest first) and stops without changing anything. Decide
-- which copy to keep for each (History shows the newest), delete the others
-- yourself, then run this again. Safe to re-run.
--
-- To see the duplicates on their own:
--   select itinerary_id, id, date, created_at, leader_notes
--   from summaries
--   where itinerary_id in (select itinerary_id from summaries where itinerary_id is not null
--                          group by itinerary_id having count(*) > 1)
--   order by itinerary_id, created_at desc;

do $$
declare
  d record;
  n int := 0;
begin
  for d in
    select s.itinerary_id, s.id, s.date, s.created_at
    from summaries s
    where s.itinerary_id in (
      select itinerary_id from summaries
      where itinerary_id is not null
      group by itinerary_id having count(*) > 1)
    order by s.itinerary_id, s.created_at desc
  loop
    n := n + 1;
    raise notice 'duplicate recap: itinerary % summary % (date %, saved %)', d.itinerary_id, d.id, d.date, d.created_at;
  end loop;
  if n > 0 then
    raise exception 'summaries has % rows for Sundays with more than one recap (listed above). Remove the extra copies, then run v34 again.', n;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'summaries_one_per_itinerary') then
    alter table summaries add constraint summaries_one_per_itinerary unique (itinerary_id);
  end if;
end$$;
