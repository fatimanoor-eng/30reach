-- Community report, part B1 (15 Dec 2026, Figma section 15: 25a / 25b / 25d / 25h / M25).
-- Team only, like the rest of Community (RLS is_team()). Clients never see these tables; they get the frozen PDF.
--
-- community_posts   + reply_url (the link to the team's reply, optional) and highlight (the star: "use it in this
--                   week's report"). Saved with set_community_extras; the browser still can't update the table.
--                   Only commented posts count in a report; a post moved back to New keeps both, they just don't count.
-- community_logs    work done outside the app ("+ Log", 25b): what, type, platform, optional link, the day it was
--                   done, the star and an optional screenshot (community-shots/{client}/logs/{id}.{ext}).
--                   Kept 90 days after done_on, like commented posts.
-- community_reports one row per client × week (week_start = the Monday, the team's local week). A draft holds the
--                   team's edits (data, any shape up to 64 KB); freeze_community_report stores the report as it is
--                   and a trigger refuses any change after that ("Freeze saves it as it is, for good").
-- community-shots   private bucket for the screenshots (JPEG / WebP, compressed in the browser to ~200 KB, rule 8).
--
-- Keeping (community_report_cleanup, run when the report page opens; no cron, rule 3):
--   logs older than 90 days, drafts older than 4 weeks (frozen reports stay until the client is deleted).
--   It returns the screenshots nothing points at any more, and the browser deletes them (Storage doesn't cascade).
--   delete-client removes {client}/ in community-shots.
--
-- Errors: not_team (42501) · post_not_found (P0002) · not_commented / bad_url / bad_report (22023)
--         report_frozen (55000)

-- ───────────────────────────────────────────── posts: reply link + star

alter table public.community_posts
  add column reply_url text check (reply_url is null or (char_length(reply_url) <= 500 and reply_url ~ '^https://\S+$')),
  add column highlight boolean not null default false;

create function public.set_community_extras(p_post uuid, p_reply_url text, p_highlight boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_url text := nullif(btrim(coalesce(p_reply_url, '')), '');
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if v_url is not null and (char_length(v_url) > 500 or v_url !~ '^https://\S+$') then
    raise exception 'bad_url' using errcode = '22023';
  end if;
  select status into v_status from public.community_posts where id = p_post;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'commented' then
    raise exception 'not_commented' using errcode = '22023';
  end if;
  update public.community_posts
     set reply_url = v_url, highlight = coalesce(p_highlight, false)
   where id = p_post;
end;
$$;
revoke execute on function public.set_community_extras(uuid, text, boolean) from public, anon;
grant execute on function public.set_community_extras(uuid, text, boolean) to authenticated;

-- ───────────────────────────────────────────── logged work

create table public.community_logs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  kind text not null check (kind in ('comment', 'dm', 'group_post', 'other')),
  platform text not null check (platform in ('instagram', 'tiktok', 'reddit', 'x', 'facebook', 'other')),
  what text not null check (char_length(btrim(what)) between 1 and 1000),
  url text check (url is null or (char_length(url) <= 500 and url ~ '^https://\S+$')),
  done_on date not null default current_date,
  highlight boolean not null default false,
  shot_path text,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  -- Named (it reads two columns): a screenshot sits in this client's logs/ folder.
  constraint community_logs_shot_check
    check (shot_path is null or (char_length(shot_path) <= 200 and shot_path like client_id::text || '/logs/%'))
);
create index community_logs_client_idx on public.community_logs (client_id, done_on desc);

alter table public.community_logs enable row level security;
grant select, delete on public.community_logs to authenticated;
grant insert (id, client_id, kind, platform, what, url, done_on, highlight, shot_path) on public.community_logs to authenticated;
grant update (kind, platform, what, url, done_on, highlight, shot_path) on public.community_logs to authenticated;
grant select, insert, update, delete on public.community_logs to service_role;
create policy "team: community logs" on public.community_logs
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- ───────────────────────────────────────────── weekly reports

create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'draft' check (status in ('draft', 'frozen')),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 204800),
  updated_by uuid default auth.uid() references public.profiles on delete set null,
  updated_at timestamptz not null default now(),
  frozen_by uuid references public.profiles on delete set null,
  frozen_at timestamptz,
  unique (client_id, week_start),
  constraint community_reports_frozen_check check ((status = 'frozen') = (frozen_at is not null))
);

alter table public.community_reports enable row level security;
grant select on public.community_reports to authenticated;
grant insert (client_id, week_start, data) on public.community_reports to authenticated;
grant update (data) on public.community_reports to authenticated;
grant select, insert, update, delete on public.community_reports to service_role;
create policy "team: community reports" on public.community_reports
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- Drafts stay small (the team's edits only); a frozen report is never changed again.
create function public.community_reports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'frozen' then
    raise exception 'report_frozen' using errcode = '55000';
  end if;
  if new.status = 'draft' and pg_column_size(new.data) > 65536 then
    raise exception 'bad_report' using errcode = '22023';
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
create trigger community_reports_guard
  before insert or update on public.community_reports
  for each row execute function public.community_reports_guard();

-- Freeze (25d "Freeze report"): the report as the browser built it, checked for shape. Once only.
create function public.freeze_community_report(p_client uuid, p_week date, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or p_data ->> 'v' is distinct from '1'
     or jsonb_typeof(p_data -> 'numbers') <> 'object' or pg_column_size(p_data) > 204800
     -- + 1: a team ahead of UTC reaches its Monday before the server does.
     or extract(isodow from p_week) <> 1 or p_week > current_date + 1 then
    raise exception 'bad_report' using errcode = '22023';
  end if;
  insert into public.community_reports as r (client_id, week_start, status, data, frozen_by, frozen_at)
  values (p_client, p_week, 'frozen', p_data, auth.uid(), now())
  on conflict (client_id, week_start) do update
    set status = 'frozen', data = excluded.data, frozen_by = excluded.frozen_by, frozen_at = excluded.frozen_at
    where r.status = 'draft'
  returning id into v_id;
  if v_id is null then
    raise exception 'report_frozen' using errcode = '55000';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.freeze_community_report(uuid, date, jsonb) from public, anon;
grant execute on function public.freeze_community_report(uuid, date, jsonb) to authenticated;

-- ───────────────────────────────────────────── screenshots bucket

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-shots', 'community-shots', false, 307200, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "team: read community shots" on storage.objects
  for select to authenticated
  using (bucket_id = 'community-shots' and (select public.is_team()));
create policy "team: upload community shots" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'community-shots' and (select public.is_team()));
create policy "team: delete community shots" on storage.objects
  for delete to authenticated
  using (bucket_id = 'community-shots' and (select public.is_team()));

-- ───────────────────────────────────────────── keeping

create function public.community_report_cleanup(p_client uuid)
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
  delete from public.community_reports
   where client_id = p_client and status = 'draft' and week_start < current_date - 35;
  -- Screenshots of logs that are gone (deleted, or past 90 days). Reports' own copies (reports/) always stay.
  return query
  select o.name from storage.objects o
   where o.bucket_id = 'community-shots'
     and o.name like p_client::text || '/logs/%'
     and o.created_at < now() - interval '1 hour' -- not one being saved right now
     and not exists (select 1 from public.community_logs l where l.shot_path = o.name);
end;
$$;
revoke execute on function public.community_report_cleanup(uuid) from public, anon;
grant execute on function public.community_report_cleanup(uuid) to authenticated;

-- ───────────────────────────────────────────── usage_overview: count community-shots per client
-- Same as 20261227130000_review_posts, with 'community-shots' added to the per-client storage buckets.
create or replace function public.usage_overview(p_from timestamptz, p_weeks_from timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'clients', coalesce((
      select jsonb_agg(row_to_json(c) order by c.name)
      from (
        select
          cl.id,
          cl.slug,
          cl.name,
          cl.initials,
          cl.brand_color,
          cl.is_demo,
          cl.archived_at,
          coalesce(e.credits, 0) as credits,
          coalesce(e.pull_credits, 0) as pull_credits,
          coalesce(e.check_credits, 0) as check_credits,
          coalesce(e.scan_credits, 0) as scan_credits,
          coalesce(e.groq_requests, 0) as groq_requests,
          coalesce(e.pulls, 0) as pulls,
          (select max(p.started_at) from public.pulls p
            where p.client_id = cl.id and not p.is_test and p.status in ('done', 'partial')) as last_pull,
          coalesce((
            select sum(coalesce((o.metadata ->> 'size')::bigint, 0))
            from storage.objects o
            where o.bucket_id in ('post-thumbs', 'idea-images', 'client-logos', 'brand-assets', 'review-media', 'community-shots')
              and (o.name like cl.id::text || '/%' or o.name = cl.logo_path)
          ), 0) as storage_bytes,
          (select count(*) from public.posts x where x.client_id = cl.id) as posts,
          (select count(*) from public.ideas x where x.client_id = cl.id) as ideas,
          (select count(*) from public.calendar_cards x where x.client_id = cl.id) as cards
        from public.clients cl
        left join (
          select
            u.client_id,
            sum(u.credits) filter (where u.provider = 'firecrawl') as credits,
            sum(u.credits) filter (where u.kind = 'pull') as pull_credits,
            sum(u.credits) filter (where u.kind = 'handle_check') as check_credits,
            sum(u.credits) filter (where u.kind in ('scan', 'competitor_search')) as scan_credits,
            sum(u.requests) filter (where u.provider = 'groq') as groq_requests,
            count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
          from public.usage_events u
          where u.created_at >= p_from
          group by u.client_id
        ) e on e.client_id = cl.id
      ) c
    ), '[]'::jsonb),
    'weeks', coalesce((
      select jsonb_agg(
        jsonb_build_object('week', w.week, 'client_id', w.client_id, 'client_name', w.client_name,
                           'unfinished', w.unfinished, 'kind', w.kind,
                           'credits', w.credits, 'pulls', w.pulls)
        order by w.week)
      from (
        select
          (date_trunc('week', u.created_at at time zone 'America/New_York'))::date as week,
          u.client_id,
          case when u.client_id is null then u.client_name end as client_name,
          (u.client_id is null and u.client_name is null
            and u.kind in ('scan', 'competitor_search')) as unfinished,
          u.kind,
          sum(u.credits) as credits,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
        from public.usage_events u
        where u.created_at >= p_weeks_from and u.provider = 'firecrawl' and u.credits > 0
        group by 1, 2, 3, 4, 5
      ) w
    ), '[]'::jsonb),
    -- 27 Nov: a client deleted since keeps its name on its usage rows: one row per name.
    'deleted', coalesce((
      select jsonb_agg(row_to_json(d) order by d.name)
      from (
        select
          u.client_name as name,
          coalesce(sum(u.credits) filter (where u.provider = 'firecrawl'), 0) as credits,
          coalesce(sum(u.credits) filter (where u.kind = 'pull'), 0) as pull_credits,
          coalesce(sum(u.credits) filter (where u.kind = 'handle_check'), 0) as check_credits,
          coalesce(sum(u.credits) filter (where u.kind in ('scan', 'competitor_search')), 0) as scan_credits,
          coalesce(sum(u.requests) filter (where u.provider = 'groq'), 0) as groq_requests,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
        from public.usage_events u
        where u.created_at >= p_from and u.client_id is null and u.client_name is not null
        group by u.client_name
      ) d
    ), '[]'::jsonb),
    -- 27 Nov: Add client runs that never became a client (their scan id was never claimed).
    'unfinished', (
      select jsonb_build_object(
        'runs', count(distinct u.ref_id),
        'credits', coalesce(sum(u.credits), 0))
      from public.usage_events u
      where u.created_at >= p_from and u.provider = 'firecrawl'
        and u.client_id is null and u.client_name is null
        and u.kind in ('scan', 'competitor_search')
    ),
    'unassigned', coalesce((
      select sum(u.credits) from public.usage_events u
      where u.created_at >= p_from and u.provider = 'firecrawl' and u.client_id is null
        and u.client_name is null and u.kind not in ('scan', 'competitor_search')
    ), 0),
    -- 27 Nov: who triggered what this billing month (actor; null = not recorded, before the fix).
    'people', coalesce((
      select jsonb_agg(row_to_json(p) order by p.credits desc, p.requests desc)
      from (
        select
          u.actor as id,
          pr.full_name,
          pr.email,
          coalesce(sum(u.credits) filter (where u.provider = 'firecrawl'), 0) as credits,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls,
          count(distinct u.ref_id) filter (where u.kind in ('scan', 'competitor_search')) as scans,
          count(*) filter (where u.kind = 'handle_check') as checks,
          coalesce(sum(u.requests) filter (where u.provider = 'groq'), 0) as requests
        from public.usage_events u
        left join public.profiles pr on pr.id = u.actor
        where u.created_at >= p_from
        group by u.actor, pr.full_name, pr.email
      ) p
    ), '[]'::jsonb)
  );
end;
$$;
