-- Review, Part 1 (Figma 22d / 22e, 10 Dec 2026): the team uploads a post (images or one video), writes the
-- caption, picks platforms and sees it the way people will. Team only; the public review link is Part 2
-- (it will add a share token to review_links).
--
-- review_links  a named batch of posts for one client ("OBU · Week 3").
-- review_posts  one post: caption, platforms, ordered media (first = cover), when it goes live, status.
--               media: [{ path, type: image | video, width, height }] in the review-media bucket, at most 10.
--               draft = ours only; in_review = added to a review link (the client sees it in Part 2).
-- review-media  private bucket: {client_id}/{post_id}/{n}.jpg|mp4|mov. Images are resized in the browser
--               (≤ 1600 px, JPEG 0.85, no size cap); videos MP4 / MOV ≤ 50 MB (the free plan's upload limit).
-- usage_overview counts review-media in each client's storage (same function, one bucket added).

-- ───────────────────────────────────────────── review_links
create table public.review_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  -- A post's link must belong to the same client (composite key below).
  unique (id, client_id)
);
create unique index review_links_client_name on public.review_links (client_id, lower(name));

alter table public.review_links enable row level security;
grant select, delete on public.review_links to authenticated;
grant insert (id, client_id, name), update (name) on public.review_links to authenticated;
grant select, insert, update, delete on public.review_links to service_role;
create policy "team: review links" on public.review_links
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- ───────────────────────────────────────────── review_posts
create table public.review_posts (
  -- Made in the browser, so uploads can go to {client_id}/{post_id}/ before the first save.
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  review_link_id uuid,
  caption text not null default '' check (char_length(caption) <= 63206),
  platforms text[] not null default '{}'
    check (platforms <@ array['instagram', 'facebook', 'x', 'linkedin', 'tiktok']::text[]),
  media jsonb not null default '[]'::jsonb
    check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 10),
  goes_live_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'in_review')),
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (review_link_id, client_id) references public.review_links (id, client_id)
    on delete set null (review_link_id)
);
create index review_posts_client on public.review_posts (client_id, created_at desc);
create index review_posts_link on public.review_posts (review_link_id) where review_link_id is not null;
create trigger review_posts_set_updated_at
  before update on public.review_posts
  for each row execute function public.set_updated_at();

alter table public.review_posts enable row level security;
grant select, delete on public.review_posts to authenticated;
grant insert (id, client_id, review_link_id, caption, platforms, media, goes_live_at, status),
  update (review_link_id, caption, platforms, media, goes_live_at, status)
  on public.review_posts to authenticated;
grant select, insert, update, delete on public.review_posts to service_role;
create policy "team: review posts" on public.review_posts
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- ───────────────────────────────────────────── review-media bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('review-media', 'review-media', false, 52428800, array['image/jpeg', 'video/mp4', 'video/quicktime'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "team: read review media" on storage.objects
  for select to authenticated
  using (bucket_id = 'review-media' and (select public.is_team()));
create policy "team: upload review media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'review-media' and (select public.is_team()));
create policy "team: delete review media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'review-media' and (select public.is_team()));

-- ───────────────────────────────────────────── usage_overview: count review-media per client
-- Same as 20261208120000_brand, with 'review-media' added to the per-client storage buckets.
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
            where o.bucket_id in ('post-thumbs', 'idea-images', 'client-logos', 'brand-assets', 'review-media')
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
