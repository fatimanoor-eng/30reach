-- Audit 1 Dec 2026 (#7): record every competitor discovery run (suggest-competitors), so an empty or odd
-- result can be explained: what was searched, what came back (and how Groq sorted it), which of Groq's own
-- proposals a search result or page confirmed, which list pages were tried, what was suggested, credits.
--
-- Written only by the Edge Function (service role). The team can read it. Runs happen before the client
-- exists: scan_id is the Add client run's id, the same one usage_events.ref_id carries (claim_scan_usage
-- links those to the client), so a run is joined to its client through usage_events when needed.
-- No client or competitor data beyond public search results and names.

create table public.discovery_runs (
  id bigint generated always as identity primary key,
  scan_id uuid,
  actor uuid references public.profiles on delete set null,
  client_name text not null,
  website text,
  scope text not null check (scope in ('local', 'national')),
  country text not null,
  status text not null check (status in ('ok', 'empty', 'failed', 'rate_limited')),
  error text,
  searched text[] not null default '{}',
  steps jsonb not null default '[]',      -- [{ step, query?, url?, ok, note? }]
  results jsonb not null default '[]',    -- [{ domain, title, kind, blocked }] (≤ 40)
  proposals jsonb not null default '[]',  -- Groq's own brands: [{ name, domain, kept }] (≤ 20)
  rivals jsonb not null default '[]',     -- [{ name, domain }]
  big jsonb not null default '[]',        -- [{ name, domain }]
  credits int not null default 0 check (credits >= 0),
  created_at timestamptz not null default now()
);
create index discovery_runs_created_idx on public.discovery_runs (created_at desc);
create index discovery_runs_scan_idx on public.discovery_runs (scan_id);

alter table public.discovery_runs enable row level security;
grant select on public.discovery_runs to authenticated;
grant select, insert, delete on public.discovery_runs to service_role;
grant usage on sequence public.discovery_runs_id_seq to service_role;
create policy "team: read" on public.discovery_runs
  for select to authenticated using ((select public.is_team()));

-- Small and bounded: keep the latest 500 runs (a run is a few KB).
create function public.discovery_runs_trim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.discovery_runs
  where id <= (select id from public.discovery_runs order by id desc offset 500 limit 1);
  return null;
end;
$$;
revoke execute on function public.discovery_runs_trim() from public, anon, authenticated;

create trigger discovery_runs_trim
  after insert on public.discovery_runs
  for each statement execute function public.discovery_runs_trim();
