-- Time tracking for the Community week report (15 Dec 2026, Figma section 15: 25b, 25d, 25e, M25b, 25i).
-- Team only, like the rest of Community (RLS is_team()). Clients see hours only when the team turns on
-- "Show hours to the client" on a draft, and then only the week's total, in the PDF and the Slack text.
--
-- community_logs  + minutes ("Time spent" in "+ Log", optional, 1 min – 24 h). Counted for whoever logged it.
-- community_time  general work not tied to one reply ("+ Add time"): who, the day, how long, an optional note.
--                 Kept 90 days, like logs.
--
-- Editing (community_time): the person who added the entry, or the person it's for, can change or delete it while
-- that week's report isn't finalized (community_week_final). Logs' time can't be added or changed in a finalized
-- week either (a trigger; the rest of a log stays editable, as before). A finalized report keeps the hours it had:
-- they're written into its JSON when it's finalized.
--
-- Errors: not_team (42501) · report_frozen (55000)

-- ───────────────────────────────────────────── is this day's week finalized?

-- The Monday of p_day's week; a frozen report for that Monday means the week is finalized. Security definer so the
-- RLS policies below can ask it without a second policy check; team only (or the service role).
create function public.community_week_final(p_client uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.community_reports r
     where r.client_id = p_client
       and r.week_start = p_day - (extract(isodow from p_day)::int - 1)
       and r.status = 'frozen'
  )
$$;
revoke execute on function public.community_week_final(uuid, date) from public, anon;
grant execute on function public.community_week_final(uuid, date) to authenticated, service_role;

-- ───────────────────────────────────────────── time on a log

alter table public.community_logs
  add column minutes integer check (minutes is null or minutes between 1 and 1440);
grant insert (minutes), update (minutes) on public.community_logs to authenticated;

create function public.community_logs_time_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- People only: the service role and cascades (delete-client) have no user.
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.minutes is not null and public.community_week_final(new.client_id, new.done_on) then
      raise exception 'report_frozen' using errcode = '55000';
    end if;
  elsif new.minutes is distinct from old.minutes
     or (old.minutes is not null and new.done_on is distinct from old.done_on) then
    if public.community_week_final(old.client_id, old.done_on)
       or (new.minutes is not null and public.community_week_final(new.client_id, new.done_on)) then
      raise exception 'report_frozen' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
create trigger community_logs_time_guard
  before insert or update on public.community_logs
  for each row execute function public.community_logs_time_guard();

-- ───────────────────────────────────────────── general time ("+ Add time")

create table public.community_time (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  -- Whose time it is (defaults to whoever adds it). Null = a removed account.
  person uuid default auth.uid() references public.profiles on delete set null,
  done_on date not null default current_date,
  minutes integer not null check (minutes between 1 and 1440),
  note text check (note is null or char_length(note) <= 300),
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index community_time_client_idx on public.community_time (client_id, done_on desc);

alter table public.community_time enable row level security;
grant select, delete on public.community_time to authenticated;
grant insert (id, client_id, person, done_on, minutes, note) on public.community_time to authenticated;
grant update (person, done_on, minutes, note) on public.community_time to authenticated;
grant select, insert, update, delete on public.community_time to service_role;

create policy "team: read community time" on public.community_time
  for select to authenticated using ((select public.is_team()));
create policy "team: add community time" on public.community_time
  for insert to authenticated
  with check (
    (select public.is_team())
    and created_by = (select auth.uid())
    and not public.community_week_final(client_id, done_on)
  );
-- Own entries (added by me, or for me), in weeks that aren't finalized: before (using) and after (with check).
create policy "team: change own community time" on public.community_time
  for update to authenticated
  using (
    (select public.is_team())
    and (created_by = (select auth.uid()) or person = (select auth.uid()))
    and not public.community_week_final(client_id, done_on)
  )
  with check (
    (select public.is_team())
    and (created_by = (select auth.uid()) or person = (select auth.uid()))
    and not public.community_week_final(client_id, done_on)
  );
create policy "team: delete own community time" on public.community_time
  for delete to authenticated
  using (
    (select public.is_team())
    and (created_by = (select auth.uid()) or person = (select auth.uid()))
    and not public.community_week_final(client_id, done_on)
  );

-- ───────────────────────────────────────────── keeping
-- Same as 20261228010000, plus time entries older than 90 days.
create or replace function public.community_report_cleanup(p_client uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  delete from public.community_logs where client_id = p_client and done_on < current_date - 90;
  delete from public.community_time where client_id = p_client and done_on < current_date - 90;
  delete from public.community_reports
   where client_id = p_client and status = 'draft' and week_start < current_date - 35;
  return query
  select o.name from storage.objects o
   where o.bucket_id = 'community-shots'
     and o.created_at < now() - interval '1 hour' -- not one being saved right now
     and (
       (o.name like p_client::text || '/logs/%'
         and not exists (select 1 from public.community_logs l where l.shot_path = o.name))
       or (o.name like p_client::text || '/posts/%'
         and not exists (select 1 from public.community_posts p where p.shot_path = o.name))
     );
end;
$$;
