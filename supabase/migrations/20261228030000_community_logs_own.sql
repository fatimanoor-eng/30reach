-- Logged work you can see and fix (29 Dec 2026, Figma section 15: 25j / 25k / M25c–e): Community › Logged and the
-- report's "Logged this week" list every log, with Edit / Delete / the star.
--
-- community_logs, who can change what (until now any teammate could change or delete any log, at any time):
--   - read and add: anyone on the team, as before;
--   - Delete: only the person who logged it, and only while that week's report isn't finalized (community_week_final);
--   - change what was done (what, kind, platform, link, day, time): only the person who logged it (trigger, not_owner);
--   - the star, "What happened" and the screenshot stay the team's (the report's Highlights section lets anyone add
--     them to a teammate's log), but nothing changes once that week's report is finalized (RLS: the row isn't visible
--     to the update, so it changes nothing; the browser reads that as "finalized").
-- The service role and cascades (delete-client) have no user and aren't limited; community_report_cleanup is
-- security definer and still removes logs older than 90 days, finalized or not.
--
-- Errors: not_owner (42501)

drop policy "team: community logs" on public.community_logs;

create policy "team: read community logs" on public.community_logs
  for select to authenticated using ((select public.is_team()));

create policy "team: add community logs" on public.community_logs
  for insert to authenticated with check ((select public.is_team()));

-- Before (using) and after (with check): a day in a finalized week can't be changed, or moved into one.
create policy "team: change community logs" on public.community_logs
  for update to authenticated
  using ((select public.is_team()) and not public.community_week_final(client_id, done_on))
  with check ((select public.is_team()) and not public.community_week_final(client_id, done_on));

create policy "team: delete own community logs" on public.community_logs
  for delete to authenticated
  using (
    (select public.is_team())
    and created_by = (select auth.uid())
    and not public.community_week_final(client_id, done_on)
  );

-- What was done is the logger's own. Runs before community_logs_time_guard (triggers fire in name order).
create function public.community_logs_owner_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (new.what, new.kind, new.platform, new.url, new.done_on, new.minutes)
       is distinct from (old.what, old.kind, old.platform, old.url, old.done_on, old.minutes)
     and old.created_by is distinct from auth.uid() then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger community_logs_owner_guard
  before update on public.community_logs
  for each row execute function public.community_logs_owner_guard();
