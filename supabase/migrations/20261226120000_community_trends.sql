-- Community: Google Trends checks shared by the team (9 Dec 2026, after 19f).
-- One row per client × keyword: the rising searches from the last check. community-trends answers from a check
-- younger than 7 days for free (no Firecrawl call), so teammates share it instead of each spending 5 credits.
-- Written by the Edge Function only (service role); the team reads. Checks older than 7 days are useless: the
-- function deletes them for the client when it saves a new one (no cron, rule 3).
-- `keyword` is stored as the function normalises it (lower case, single spaces), so "Meal Prep" = "meal prep".

create table public.community_trends (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients on delete cascade,
  keyword text not null check (char_length(keyword) between 2 and 60 and keyword = lower(btrim(keyword))),
  -- [{ query, growth, breakout }], at most 8 (trends-logic.ts › TRENDS_MAX)
  rising jsonb not null default '[]'::jsonb check (jsonb_typeof(rising) = 'array'),
  low_volume boolean not null default false,
  credits_used int not null default 0 check (credits_used >= 0),
  checked_by uuid references public.profiles on delete set null,
  checked_at timestamptz not null default now(),
  unique (client_id, keyword)
);
create index community_trends_client_idx on public.community_trends (client_id, checked_at desc);

alter table public.community_trends enable row level security;
grant select on public.community_trends to authenticated;
grant select, insert, update, delete on public.community_trends to service_role;
grant usage on sequence public.community_trends_id_seq to service_role;
create policy "team: read google trends checks" on public.community_trends
  for select to authenticated using ((select public.is_team()));
