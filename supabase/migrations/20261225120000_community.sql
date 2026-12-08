-- Slice 19 Community (8 Dec 2026, Figma 21a / 21b / M21; spike: INTEGRATIONS.md › Community spike).
-- Team only (every app route is behind RequireTeam; RLS here is is_team()). Clients never see it.
--
-- watch_terms       the client's watchlist: hashtags, search terms, subreddits, per platform. Valid pairs:
--                   instagram + hashtag · tiktok / x + hashtag or search · reddit + subreddit or search.
--                   `term` is stored bare (no '#', 'r/' or quotes); one per client × platform × kind × term.
-- community_runs    one "Find posts" (pulled only on a button press, rule 3): budget, credits, counts, problems.
--                   One running run per client; written by the Edge Functions only.
-- community_tasks   one page call per term (all X terms share one task: one OR search), leased like pull_tasks.
-- community_posts   found posts, once per client × platform × external_id (finding one again only refreshes
--                   its counts and adds the term to found_via; the status is never reset). Status new /
--                   commented / skipped with who and when (set_community_status), Blip's latest draft (19e).
-- community_seen    posts already shown and since removed, so they don't come back (kept 90 days).
--
-- Keeping (community_cleanup, run at the start of every Find posts; no cron, rule 3):
--   new        14 days after first found
--   skipped    14 days after it was skipped
--   commented  90 days after it was marked (the weekly tally reads status_by / status_at)
-- Removed posts go to community_seen; their thumbnails (post-thumbs/{client}/community/…) are returned so the
-- Edge Function deletes them (Storage doesn't cascade). delete-client already removes {client}/ in post-thumbs.
--
-- Errors: not_team (42501) · post_not_found (P0002) · bad_status (22023) · bad_comment (22023)

-- ───────────────────────────────────────────── watch terms

create table public.watch_terms (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  platform text not null check (platform in ('instagram', 'tiktok', 'reddit', 'x')),
  kind text not null check (kind in ('hashtag', 'search', 'subreddit')),
  term text not null check (char_length(term) between 1 and 80 and term = btrim(term)),
  source text not null default 'person' check (source in ('person', 'blip')),
  -- not_found: the last Find posts said it doesn't exist (a made-up subreddit costs 0 credits)
  status text not null default 'unchecked' check (status in ('unchecked', 'ok', 'not_found')),
  last_found_at timestamptz,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  check (
    (platform = 'instagram' and kind = 'hashtag')
    or (platform in ('tiktok', 'x') and kind in ('hashtag', 'search'))
    or (platform = 'reddit' and kind in ('subreddit', 'search'))
  ),
  check (kind <> 'hashtag' or term ~ '^[[:alnum:]_]+$'),
  check (kind <> 'subreddit' or term ~ '^[A-Za-z0-9_]{2,21}$')
);
create unique index watch_terms_unique on public.watch_terms (client_id, platform, kind, lower(term));

alter table public.watch_terms enable row level security;
grant select, delete on public.watch_terms to authenticated;
grant insert (client_id, platform, kind, term, source) on public.watch_terms to authenticated;
grant select, insert, update, delete on public.watch_terms to service_role;
create policy "team: watch terms" on public.watch_terms
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- At most 20 terms per client (a Find posts stays under its credit cap).
create function public.watch_terms_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.watch_terms where client_id = new.client_id) >= 20 then
    raise exception 'too_many_terms' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.watch_terms_limit() from public, anon, authenticated;
create trigger watch_terms_limit before insert on public.watch_terms
  for each row execute function public.watch_terms_limit();

-- ───────────────────────────────────────────── runs + tasks

create table public.community_runs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  started_by uuid default auth.uid() references public.profiles on delete set null,
  status text not null default 'running' check (status in ('running', 'done', 'partial', 'failed')),
  credits_budget int not null check (credits_budget between 0 and 100),
  credits_used int not null default 0 check (credits_used >= 0),
  found int not null default 0 check (found >= 0),
  new_posts int not null default 0 check (new_posts >= 0),
  problems jsonb not null default '[]' check (jsonb_typeof(problems) = 'array'),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index community_runs_client_idx on public.community_runs (client_id, started_at desc);
create unique index community_runs_one_running on public.community_runs (client_id) where status = 'running';

alter table public.community_runs enable row level security;
grant select on public.community_runs to authenticated;
grant select, insert, update, delete on public.community_runs to service_role;
create policy "team: read community runs" on public.community_runs
  for select to authenticated using ((select public.is_team()));

create table public.community_tasks (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.community_runs on delete cascade,
  platform text not null check (platform in ('instagram', 'tiktok', 'reddit', 'x')),
  -- [{ id, kind, term }]: one term, or every X term (one OR search)
  terms jsonb not null check (jsonb_typeof(terms) = 'array' and jsonb_array_length(terms) between 1 and 20),
  status text not null default 'todo' check (status in ('todo', 'running', 'done', 'failed')),
  error text check (error is null or char_length(error) <= 200),
  credits int not null default 0 check (credits >= 0),
  found int not null default 0 check (found >= 0),
  lease_until timestamptz
);
create index community_tasks_run_idx on public.community_tasks (run_id, id);

alter table public.community_tasks enable row level security;
grant select on public.community_tasks to authenticated;
grant select, insert, update, delete on public.community_tasks to service_role;
grant usage on sequence public.community_tasks_id_seq to service_role;
create policy "team: read community tasks" on public.community_tasks
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── posts

create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  platform text not null check (platform in ('instagram', 'tiktok', 'reddit', 'x')),
  external_id text not null check (char_length(external_id) between 1 and 100),
  url text not null check (char_length(url) <= 500 and url ~ '^https://'),
  author text not null default '' check (char_length(author) <= 100),
  author_name text not null default '' check (char_length(author_name) <= 100),
  community text check (community is null or char_length(community) <= 50), -- the subreddit
  title text not null default '' check (char_length(title) <= 300),
  body text not null default '' check (char_length(body) <= 2000),
  likes int check (likes is null or likes >= 0),
  comments int check (comments is null or comments >= 0),
  posted_at timestamptz,
  thumb_path text check (thumb_path is null or char_length(thumb_path) <= 200),
  found_via text[] not null default '{}', -- labels: '#glp1', 'r/Semaglutide', '"compounded semaglutide"'
  first_run_id uuid references public.community_runs on delete set null,
  first_found_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'commented', 'skipped')),
  status_by uuid references public.profiles on delete set null,
  status_at timestamptz,
  draft jsonb check (draft is null or (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 8000)),
  comment_text text check (comment_text is null or char_length(comment_text) <= 2000),
  unique (client_id, platform, external_id)
);
create index community_posts_feed_idx on public.community_posts (client_id, status, posted_at desc);
create index community_posts_tally_idx on public.community_posts (client_id, status_at)
  where status <> 'new';

alter table public.community_posts enable row level security;
grant select on public.community_posts to authenticated;
grant select, insert, update, delete on public.community_posts to service_role;
create policy "team: read community posts" on public.community_posts
  for select to authenticated using ((select public.is_team()));

create table public.community_seen (
  client_id uuid not null references public.clients on delete cascade,
  platform text not null,
  external_id text not null,
  seen_at timestamptz not null default now(),
  primary key (client_id, platform, external_id)
);
alter table public.community_seen enable row level security;
grant select, insert, update, delete on public.community_seen to service_role;
-- No policy for authenticated: the browser never needs it.

-- ───────────────────────────────────────────── status (Mark as commented / Skip / back to New)

create function public.set_community_status(p_post uuid, p_status text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if p_status not in ('new', 'commented', 'skipped') then
    raise exception 'bad_status' using errcode = '22023';
  end if;
  if p_comment is not null and char_length(p_comment) > 2000 then
    raise exception 'bad_comment' using errcode = '22023';
  end if;
  update public.community_posts
     set status = p_status,
         status_by = case when p_status = 'new' then null else auth.uid() end,
         status_at = case when p_status = 'new' then null else now() end,
         comment_text = case when p_status = 'commented' then coalesce(p_comment, comment_text) else comment_text end
   where id = p_post;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_community_status(uuid, text, text) from public, anon;
grant execute on function public.set_community_status(uuid, text, text) to authenticated;

-- ───────────────────────────────────────────── cleanup (start of every Find posts; service role only)

create function public.community_cleanup(p_client uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.community_seen where client_id = p_client and seen_at < now() - interval '90 days';

  return query
  with gone as (
    delete from public.community_posts
     where client_id = p_client
       and (
         (status = 'new' and first_found_at < now() - interval '14 days')
         or (status = 'skipped' and status_at < now() - interval '14 days')
         or (status = 'commented' and status_at < now() - interval '90 days')
       )
    returning platform, external_id, thumb_path
  ), remembered as (
    insert into public.community_seen (client_id, platform, external_id)
    select p_client, platform, external_id from gone
    on conflict (client_id, platform, external_id) do update set seen_at = now()
  )
  select thumb_path from gone where thumb_path is not null;

  -- Runs: keep the latest 20 per client (tasks cascade).
  delete from public.community_runs
   where client_id = p_client and status <> 'running'
     and id not in (select id from public.community_runs where client_id = p_client
                    order by started_at desc limit 20);
end;
$$;
revoke execute on function public.community_cleanup(uuid) from public, anon, authenticated;
grant execute on function public.community_cleanup(uuid) to service_role;

-- ───────────────────────────────────────────── usage

alter table public.usage_events drop constraint usage_events_kind_check;
alter table public.usage_events
  add constraint usage_events_kind_check
    check (kind in ('pull', 'handle_check', 'scan', 'competitor_search', 'groq', 'scene', 'community'));
