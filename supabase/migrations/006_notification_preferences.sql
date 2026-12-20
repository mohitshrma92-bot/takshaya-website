-- Takshaya backend, part 6: each user can turn notification emails off.
-- Run after 001-005. Safe to re-run.
--
-- In-site notifications (the bell) always stay on. Only the email is optional,
-- and decisions about your verification are always emailed.

create table if not exists public.notification_preferences (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  email_enabled boolean not null default true,
  updated_at    timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists "prefs: own read"   on public.notification_preferences;
drop policy if exists "prefs: own add"    on public.notification_preferences;
drop policy if exists "prefs: own change" on public.notification_preferences;

create policy "prefs: own read" on public.notification_preferences
  for select to authenticated using (user_id = auth.uid());
create policy "prefs: own add" on public.notification_preferences
  for insert to authenticated with check (user_id = auth.uid());
create policy "prefs: own change" on public.notification_preferences
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.notification_preferences from anon, authenticated;
grant select, insert, update on public.notification_preferences to authenticated;

notify pgrst, 'reload schema';
