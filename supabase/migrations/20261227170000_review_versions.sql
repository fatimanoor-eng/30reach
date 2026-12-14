-- Review v2, Round B1 (14 Dec 2026; docs/REVIEW_V2_PLAN.md §1.4–1.6, §1.9): one post, a version per platform.
--
-- review_versions  one row per platform a post goes to ("a platform is on when its row exists"): its format, its
--                  own caption / media (null = use the post's main caption / media), poll, thread, link, and the
--                  client's decision on that version (to_review | approved | changes).
-- review_posts     keeps the idea: title, main caption, main media, when it goes live, its link and status
--                  (draft / in_review until Round C). + kind (post | profile) and profile_part (Round B2 uses them).
--                  platforms, formats, captions, poll, thread, link and the decision columns move to the versions.
--
-- A team edit sends versions back to "To review" (decision 3). Two triggers, which src/features/review and
-- supabase/functions/_shared/review-versions.ts (versionsReset) mirror; scripts/check-review.mjs runs the same
-- cases against the database:
--   1. a version's own content changes (format, caption, media, poll, thread, link) → that version;
--   2. the post's main caption changes → versions using it (caption null); main media → versions using it (media
--      null); title or goes-live date → every version.
-- Only a decided version (approved or changes) goes back; approved ones are marked "changed after approval".
--
-- The editor saves a post and its versions in one transaction with save_review_post() (runs as the caller, so RLS
-- and the column grants below still apply). The client's decisions are written by review-public (service role).

-- ───────────────────────────────────────────── review_posts: kind
alter table public.review_posts
  add column kind text not null default 'post' check (kind in ('post', 'profile')),
  add column profile_part text check (profile_part is null or profile_part in ('banner', 'avatar', 'bio'));
-- Its own name: the inline checks above are auto-named review_posts_kind_check / review_posts_profile_part_check.
alter table public.review_posts
  add constraint review_posts_kind_profile_part_check check ((kind = 'profile') = (profile_part is not null));
grant insert (kind, profile_part) on public.review_posts to authenticated;

-- ───────────────────────────────────────────── review_versions
create table public.review_versions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.review_posts on delete cascade,
  -- Filled from the post (trigger below), like review_comments.
  client_id uuid not null references public.clients on delete cascade,
  platform text not null check (platform in ('instagram', 'facebook', 'x', 'linkedin', 'tiktok')),
  format text not null check (format in ('post', 'carousel', 'reel', 'story', 'text', 'photo', 'photos',
    'image', 'images', 'video', 'document', 'poll', 'thread', 'link')),
  -- null = the post's main caption / main media.
  caption text check (caption is null or char_length(caption) <= 63206),
  media jsonb check (media is null or (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 20)),
  poll jsonb
    check (poll is null or (jsonb_typeof(poll) = 'object' and jsonb_typeof(poll -> 'options') = 'array'
      and jsonb_array_length(poll -> 'options') <= 4)),
  thread jsonb not null default '[]'::jsonb
    check (jsonb_typeof(thread) = 'array' and jsonb_array_length(thread) <= 24),
  link jsonb
    check (link is null or (jsonb_typeof(link) = 'object' and char_length(link ->> 'url') <= 2048)),
  status text not null default 'to_review' check (status in ('to_review', 'approved', 'changes')),
  decided_by_name text check (decided_by_name is null or char_length(decided_by_name) <= 60),
  decided_at timestamptz,
  changed_after_approval boolean not null default false,
  -- Instagram, Facebook, X, LinkedIn, TikTok.
  position int not null default 0 check (position between 0 and 9),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, platform)
);
create index review_versions_client on public.review_versions (client_id);
create trigger review_versions_set_updated_at
  before update on public.review_versions
  for each row execute function public.set_updated_at();

create or replace function public.review_versions_fill_client()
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
create trigger review_versions_fill_client
  before insert on public.review_versions
  for each row execute function public.review_versions_fill_client();

alter table public.review_versions enable row level security;
grant select, delete on public.review_versions to authenticated;
-- The team writes the content; status and the decision columns are written by review-public only.
grant insert (post_id, platform, format, caption, media, poll, thread, link, position),
  update (format, caption, media, poll, thread, link, position)
  on public.review_versions to authenticated;
grant select, insert, update, delete on public.review_versions to service_role;
create policy "team: review versions" on public.review_versions
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- ───────────────────────────────────────────── back to "To review" (1): a version's own content
create or replace function public.review_versions_reset()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('approved', 'changes')
     and new.status = old.status
     and (new.format, new.caption, new.media, new.poll, new.thread, new.link)
         is distinct from
         (old.format, old.caption, old.media, old.poll, old.thread, old.link)
  then
    new.status := 'to_review';
    new.changed_after_approval := old.status = 'approved';
  end if;
  return new;
end;
$$;
create trigger review_versions_reset
  before update on public.review_versions
  for each row execute function public.review_versions_reset();

-- ───────────────────────────────────────────── back to "To review" (2): the post's main caption / media / date
-- security definer: the team edits the post, but may not write a version's status (column grants above). This
-- function only touches the versions of the post being updated, which the caller was already allowed to update.
create or replace function public.review_posts_reset_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caption_changed boolean := new.caption is distinct from old.caption;
  media_changed boolean := new.media is distinct from old.media;
  all_changed boolean := (new.title, new.goes_live_at) is distinct from (old.title, old.goes_live_at);
begin
  if caption_changed or media_changed or all_changed then
    update public.review_versions v
       set changed_after_approval = v.status = 'approved',
           status = 'to_review'
     where v.post_id = new.id
       and v.status in ('approved', 'changes')
       and (all_changed
            or (caption_changed and v.caption is null)
            or (media_changed and v.media is null));
  end if;
  return null;
end;
$$;
revoke all on function public.review_posts_reset_versions() from public, anon, authenticated;

-- ───────────────────────────────────────────── save a post and its versions together
/**
 * The editor's save: insert the post (p_is_new) or update it, then make its versions exactly p_versions (insert
 * new platforms, update the others, delete the ones turned off). Runs as the caller: RLS and column grants apply.
 * p_post: { id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind, profile_part }.
 * p_versions: [{ platform, format, caption, media, poll, thread, link, position }]; caption / media null = main.
 */
create or replace function public.save_review_post(p_post jsonb, p_versions jsonb, p_is_new boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := (p_post ->> 'id')::uuid;
  v_platforms text[];
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if jsonb_typeof(p_versions) <> 'array' then
    raise exception 'bad_versions' using errcode = '22023';
  end if;

  if p_is_new then
    insert into public.review_posts
      (id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind, profile_part)
    values (
      v_id,
      (p_post ->> 'client_id')::uuid,
      (p_post ->> 'review_link_id')::uuid,
      p_post ->> 'title',
      coalesce(p_post ->> 'caption', ''),
      coalesce(p_post -> 'media', '[]'::jsonb),
      (p_post ->> 'goes_live_at')::timestamptz,
      coalesce(p_post ->> 'status', 'draft'),
      coalesce(p_post ->> 'kind', 'post'),
      p_post ->> 'profile_part'
    );
  else
    -- Always written (also when only a version changed), so updated_at says when it was last saved.
    update public.review_posts
       set review_link_id = (p_post ->> 'review_link_id')::uuid,
           title = p_post ->> 'title',
           caption = coalesce(p_post ->> 'caption', ''),
           media = coalesce(p_post -> 'media', '[]'::jsonb),
           goes_live_at = (p_post ->> 'goes_live_at')::timestamptz,
           status = coalesce(p_post ->> 'status', 'draft')
     where id = v_id;
    if not found then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
  end if;

  select coalesce(array_agg(e ->> 'platform'), '{}') into v_platforms
    from jsonb_array_elements(p_versions) e;
  delete from public.review_versions where post_id = v_id and platform <> all (v_platforms);

  insert into public.review_versions (post_id, platform, format, caption, media, poll, thread, link, position)
  select v_id,
         e ->> 'platform',
         e ->> 'format',
         e ->> 'caption',
         case when jsonb_typeof(e -> 'media') = 'array' then e -> 'media' end,
         case when jsonb_typeof(e -> 'poll') = 'object' then e -> 'poll' end,
         case when jsonb_typeof(e -> 'thread') = 'array' then e -> 'thread' else '[]'::jsonb end,
         case when jsonb_typeof(e -> 'link') = 'object' then e -> 'link' end,
         coalesce((e ->> 'position')::int, 0)
    from jsonb_array_elements(p_versions) e
  on conflict (post_id, platform) do update
     set format = excluded.format,
         caption = excluded.caption,
         media = excluded.media,
         poll = excluded.poll,
         thread = excluded.thread,
         link = excluded.link,
         position = excluded.position;
end;
$$;
revoke all on function public.save_review_post(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_review_post(jsonb, jsonb, boolean) to authenticated;

-- ───────────────────────────────────────────── copy today's posts into versions (§1.9)
insert into public.review_versions
  (post_id, client_id, platform, format, caption, media, poll, thread, link, status, decided_by_name,
   decided_at, changed_after_approval, position)
select p.id,
       p.client_id,
       pl.platform,
       coalesce(
         -- A saved format the versions accept (formats had no check), else the media's default.
         case when p.formats ->> pl.platform in ('post', 'carousel', 'reel', 'story', 'text', 'photo', 'photos',
           'image', 'images', 'video', 'document', 'poll', 'thread', 'link') then p.formats ->> pl.platform end,
         -- No format saved (posts from before 11 Dec): the first that fits the media, as autoFormat() picks.
         case
           when jsonb_array_length(p.media) = 0 then
             case pl.platform when 'instagram' then 'post' when 'tiktok' then 'video' else 'text' end
           when p.media -> 0 ->> 'type' = 'pdf' then 'document'
           when p.media -> 0 ->> 'type' = 'video' then
             case pl.platform when 'instagram' then 'reel' else 'video' end
           when jsonb_array_length(p.media) = 1 then
             case pl.platform when 'instagram' then 'post' when 'facebook' then 'photo' when 'x' then 'images'
               when 'linkedin' then 'image' else 'photo' end
           else
             case pl.platform when 'instagram' then 'carousel' when 'facebook' then 'photos' when 'x' then 'images'
               when 'linkedin' then 'images' else 'photo' end
         end),
       p.captions ->> pl.platform,
       null,
       case when pl.platform in ('x', 'linkedin') then p.poll end,
       case when pl.platform = 'x' then p.thread else '[]'::jsonb end,
       case when p.formats ->> pl.platform = 'link' then p.link end,
       case p.client_status when 'waiting' then 'to_review' else p.client_status end,
       p.decided_by_name,
       p.decided_at,
       p.changed_after_approval,
       array_position(array['instagram', 'facebook', 'x', 'linkedin', 'tiktok'], pl.platform) - 1
  from public.review_posts p
  -- distinct: platforms had no uniqueness check; a repeated platform becomes one version.
  cross join lateral (select distinct x from unnest(p.platforms) x) as pl(platform);

do $$
declare
  expected bigint;
  copied bigint;
begin
  select count(*) into expected
    from public.review_posts p cross join lateral (select distinct x from unnest(p.platforms) x) d;
  select count(*) into copied from public.review_versions;
  if expected <> copied then
    raise exception 'review_versions copy: expected % rows, got %', expected, copied;
  end if;
end;
$$;

-- ───────────────────────────────────────────── drop what moved
drop trigger review_posts_reapprove on public.review_posts;
drop function public.review_posts_reapprove();

alter table public.review_posts
  drop column platforms,
  drop column formats,
  drop column captions,
  drop column poll,
  drop column thread,
  drop column link,
  drop column client_status,
  drop column decided_by_name,
  drop column decided_at,
  drop column changed_after_approval;

-- Created after the copy, so the copy above doesn't run it.
create trigger review_posts_reset_versions
  after update on public.review_posts
  for each row execute function public.review_posts_reset_versions();
