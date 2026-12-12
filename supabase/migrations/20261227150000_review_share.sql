-- Review, Part 2 (Figma 22a / 22b / 22c, 11 Dec 2026): the client review link. Clients open /r/{token} with no
-- login, see the link's posts, pin comments on the media and approve or ask for changes.
--
-- Clients never touch these tables: everything they do goes through the `review-public` Edge Function (service
-- role), which checks the token first. RLS stays team only, as in Part 1.
--
-- review_links     + share_token (32 random bytes, URL-safe), expires_at (30 days), revoked_at.
--                  "New link" = new_review_token(): a new token and 30 more days (the old URL stops working).
-- review_posts     + title (optional, ≤ 80), client_status (waiting | approved | changes), decided_by_name,
--                  decided_at, changed_after_approval. A team edit to an approved post puts it back to waiting
--                  (trigger below), so the client sees "Changed after approval".
-- review_comments  the thread on a post: the team's (signed in) and the client's (through the function), with an
--                  optional pin (slide, x %, y %). The team can resolve them.
-- review_reads     when each team member last opened a post (unread = client comments since then).

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────────────────────────── share token
/** 32 random bytes as base64url (43 characters, no padding). */
create or replace function public.new_share_token()
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
$$;
-- Runs as the owner (pgcrypto lives in `extensions`); the team needs it for the column default when it makes a link.
revoke all on function public.new_share_token() from public, anon;
grant execute on function public.new_share_token() to authenticated;

alter table public.review_links
  add column share_token text not null default public.new_share_token(),
  add column expires_at timestamptz not null default (now() + interval '30 days'),
  add column revoked_at timestamptz;
alter table public.review_links
  add constraint review_links_share_token_key unique (share_token),
  add constraint review_links_share_token_check check (char_length(share_token) >= 43);

-- The team may change the expiry and revoke; a token is only ever made here (never typed in).
grant update (name, expires_at, revoked_at) on public.review_links to authenticated;

/** "New link": a fresh token, 30 more days, not revoked. The old URL stops working at once. Team only. */
create or replace function public.new_review_token(p_link uuid)
returns table (share_token text, expires_at timestamptz, revoked_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  return query
    update public.review_links l
       set share_token = public.new_share_token(),
           expires_at = now() + interval '30 days',
           revoked_at = null
     where l.id = p_link
    returning l.share_token, l.expires_at, l.revoked_at;
end;
$$;
revoke all on function public.new_review_token(uuid) from public, anon;
grant execute on function public.new_review_token(uuid) to authenticated;

-- ───────────────────────────────────────────── review_posts: title and the client's decision
alter table public.review_posts
  add column title text check (title is null or (char_length(title) between 1 and 80 and title = btrim(title))),
  add column client_status text not null default 'waiting'
    check (client_status in ('waiting', 'approved', 'changes')),
  add column decided_by_name text check (decided_by_name is null or char_length(decided_by_name) <= 60),
  add column decided_at timestamptz,
  add column changed_after_approval boolean not null default false;

-- The team writes the title; the decision columns are written by review-public only (service role).
grant insert (title), update (title) on public.review_posts to authenticated;

/**
 * A team edit to an approved post (caption, media, platforms, formats, captions, poll, thread, link, title or
 * when it goes live) puts it back to waiting, marked "changed after approval". The client's next decision
 * clears the mark (review-public sets it to false).
 */
create or replace function public.review_posts_reapprove()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.client_status = 'approved'
     and new.client_status = 'approved'
     and (new.caption, new.platforms, new.media, new.formats, new.captions, new.poll, new.thread, new.link,
          new.title, new.goes_live_at)
         is distinct from
         (old.caption, old.platforms, old.media, old.formats, old.captions, old.poll, old.thread, old.link,
          old.title, old.goes_live_at)
  then
    new.client_status := 'waiting';
    new.changed_after_approval := true;
  end if;
  return new;
end;
$$;
create trigger review_posts_reapprove
  before update on public.review_posts
  for each row execute function public.review_posts_reapprove();

-- ───────────────────────────────────────────── review_comments
create table public.review_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.review_posts on delete cascade,
  -- Filled from the post (trigger below): the team's list query filters on it.
  client_id uuid not null references public.clients on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60 and author_name = btrim(author_name)),
  author_kind text not null check (author_kind in ('team', 'client')),
  body text not null check (char_length(body) between 1 and 2000 and body = btrim(body)),
  -- Which slide (or page) the pin is on, 0 = the first.
  slide int not null default 0 check (slide between 0 and 299),
  pin_x numeric(5, 2) check (pin_x between 0 and 100),
  pin_y numeric(5, 2) check (pin_y between 0 and 100),
  resolved_at timestamptz,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint review_comments_pin_check check ((pin_x is null) = (pin_y is null))
);
create index review_comments_post on public.review_comments (post_id, created_at);
create index review_comments_client on public.review_comments (client_id, created_at);

create or replace function public.review_comments_fill_client()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select p.client_id into new.client_id from public.review_posts p where p.id = new.post_id;
  if new.client_id is null then
    raise exception 'post_not_found' using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger review_comments_fill_client
  before insert on public.review_comments
  for each row execute function public.review_comments_fill_client();

alter table public.review_comments enable row level security;
grant select on public.review_comments to authenticated;
-- The team writes only team comments (a reply) and resolves; client comments come from review-public.
grant insert (post_id, author_name, author_kind, body, slide, pin_x, pin_y),
  update (resolved_at)
  on public.review_comments to authenticated;
grant select, insert, update, delete on public.review_comments to service_role;
create policy "team: read review comments" on public.review_comments
  for select to authenticated using ((select public.is_team()));
create policy "team: write team comments" on public.review_comments
  for insert to authenticated
  with check ((select public.is_team()) and author_kind = 'team' and created_by = (select auth.uid()));
create policy "team: resolve review comments" on public.review_comments
  for update to authenticated
  using ((select public.is_team())) with check ((select public.is_team()));

-- ───────────────────────────────────────────── review_reads (unread counts, per team member)
create table public.review_reads (
  user_id uuid not null references public.profiles on delete cascade default auth.uid(),
  post_id uuid not null references public.review_posts on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index review_reads_post on public.review_reads (post_id);

alter table public.review_reads enable row level security;
grant select on public.review_reads to authenticated;
grant insert (post_id, seen_at), update (post_id, seen_at) on public.review_reads to authenticated;
grant select, insert, update, delete on public.review_reads to service_role;
create policy "team: own reads" on public.review_reads
  for all to authenticated
  using ((select public.is_team()) and user_id = (select auth.uid()))
  with check ((select public.is_team()) and user_id = (select auth.uid()));
