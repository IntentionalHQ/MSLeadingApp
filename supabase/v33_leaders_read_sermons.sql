-- v33 (Lead flow, Step 5): every approved leader may READ the sermon series,
-- so New Sunday can fill in the lesson title and passage from the series by
-- date, and Lead can show that week's big idea. NOT YET RUN: run it in the
-- Supabase SQL editor when you're ready. Additive and safe to re-run.
--
-- Before this, reading needed can_use('sermons'), and Sermon series starts
-- admin-only, so for plain leaders the auto-fill found nothing (the app
-- quietly skips it when the read is refused, so nothing breaks either way).
--
-- Editing is unchanged: adding, changing and removing series and weeks stays
-- admin/manager only (is_staff(), v28). The Sermons pages themselves still
-- follow the admin-only switch in Settings; this only lets the data be read.
-- The ChatGPT connector rules (v29_mcp_guard) are separate restrictive rules
-- and still apply on top.
--
-- Needs v22 (is_approved) and v28 (the sermon tables).

drop policy if exists sermon_series_read on sermon_series;
create policy sermon_series_read on sermon_series for select to authenticated using (is_approved());

drop policy if exists sermon_weeks_read on sermon_weeks;
create policy sermon_weeks_read on sermon_weeks for select to authenticated using (is_approved());
