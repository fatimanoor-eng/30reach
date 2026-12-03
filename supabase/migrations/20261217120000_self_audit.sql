-- Self-audit, "us vs them" (2 Dec 2026, Figma 06e–06f / M06e): the client's own social accounts are pulled
-- like a competitor on Refresh and shown everywhere as "You". The client is ONE row in competitors marked
-- is_self, so pull tasks, posts, keep-last-2, What's new and every number rule work unchanged.
--   is_self  true = this row is the client itself. Its handles are copied from client_platforms (the
--            accounts in Client settings) by pull-start on every Refresh; the Competitors page, discovery
--            and competitor counts leave it out.
-- At most one self row per client. RLS on competitors already covers this column.

alter table public.competitors
  add column if not exists is_self boolean not null default false;

create unique index if not exists competitors_one_self_per_client
  on public.competitors (client_id) where is_self;

comment on column public.competitors.is_self is
  'The client''s own accounts ("You"), synced from client_platforms by pull-start (2 Dec 2026).';
