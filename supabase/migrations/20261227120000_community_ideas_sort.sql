-- Community refinements (10 Dec 2026).
--
-- 1. watch_terms.sort: which posts Find posts asks for, per term. newest (default) or top (the past week's most
--    liked). Sources that can't sort (Instagram hashtags) always fetch newest; community-logic.ts › SORTS. The
--    team picks it on the watchlist: insert and update of this one column.
-- 2. community_ideas: Blip's watchlist ideas per client (hashtags and subreddits from the brand's pillars and
--    voice, Groq), shared by the team until someone asks for new ones. Subreddits are checked first and only
--    the ones that exist are kept in `ideas`; `subreddit_checks` remembers every check (also the missing ones)
--    for 30 days, so asking again doesn't pay twice. Written by community-ideas only (service role).

alter table public.watch_terms
  add column sort text not null default 'newest' check (sort in ('newest', 'top'));
grant insert (sort), update (sort) on public.watch_terms to authenticated;

create table public.community_ideas (
  client_id uuid primary key references public.clients on delete cascade,
  -- [{ kind: hashtag | subreddit, term, pillar, weekPosts?, members? }]
  ideas jsonb not null default '[]'::jsonb check (jsonb_typeof(ideas) = 'array'),
  -- [{ name, exists, weekPosts, members, checkedAt }]
  subreddit_checks jsonb not null default '[]'::jsonb check (jsonb_typeof(subreddit_checks) = 'array'),
  credits_used int not null default 0 check (credits_used >= 0),
  made_by uuid references public.profiles on delete set null,
  made_at timestamptz not null default now()
);

alter table public.community_ideas enable row level security;
grant select on public.community_ideas to authenticated;
grant select, insert, update, delete on public.community_ideas to service_role;
create policy "team: read blip's watchlist ideas" on public.community_ideas
  for select to authenticated using ((select public.is_team()));
