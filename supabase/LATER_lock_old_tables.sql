-- NOT A MIGRATION YET. DO NOT RUN until sign-in is live on `main`
-- (ms-leading-app.vercel.app). Running it earlier breaks the live site,
-- which still reads and writes with no login.
--
-- What it does: every older table (Sundays, teams, cards, games, question
-- banks...) is currently open to anyone holding the public "anon" key. This
-- swaps each table's open "_allow_all" rule for one that only lets APPROVED,
-- signed-in people in. After this, archiving or deleting an account cuts that
-- person off from all data, not just chat and accounts.
--
-- Needs v22_accounts_chat.sql (it defines is_approved()). Safe to re-run.
-- When it's time, rename it to the next vNN_ number and run it.

do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public' and tablename not in ('profiles', 'chat_messages')
  loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists %I on %I;', t || '_allow_all', t);
    execute format('drop policy if exists %I on %I;', t || '_approved_only', t);
    execute format(
      'create policy %I on %I for all to authenticated using (is_approved()) with check (is_approved());',
      t || '_approved_only', t
    );
    execute format('revoke all on %I from anon;', t);
  end loop;
end$$;
