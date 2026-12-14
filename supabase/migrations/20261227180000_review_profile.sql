-- Review v2, Round B2 (14 Dec 2026; docs/REVIEW_V2_PLAN.md Round B, Figma 23d / 23e): the client decides per
-- platform, and profile setup items.
--
-- review_comments  + platform    the version a note was left on (null = the whole post, older notes). "Ask for
--                                changes" is per platform, so its note says which one.
-- review_versions  format + 'profile'  a profile setup item's one version.
-- review_posts     a profile item (kind = 'profile', decision 6, Fatima's answer 2 on 14 Dec):
--                    - one platform: Instagram and TikTok take a profile picture or a bio; Facebook (cover), X
--                      (header) and LinkedIn (banner) take a banner, a profile picture or a bio;
--                    - banner / avatar = at most one image (the main media); bio = text (the main caption), no media;
--                    - no goes-live date ("goes live when you approve").
--                  The checks that need only the post are a check constraint; the ones that need its version are
--                  two triggers (review_versions_check_kind, review_posts_check_part).
-- save_review_post() also writes profile_part, never a date on a profile item, and deletes the versions turned off
-- before it updates the post (so changing an Instagram picture into a LinkedIn banner passes the part check).
-- review_posts_reset_versions(): a change of profile part also sends the version back to "To review".

-- ───────────────────────────────────────────── review_comments: platform
-- Named check in its own statement (an inline one would be auto-named review_comments_platform_check too).
alter table public.review_comments add column platform text;
alter table public.review_comments
  add constraint review_comments_platform_check
  check (platform is null or platform in ('instagram', 'facebook', 'x', 'linkedin', 'tiktok'));
grant insert (platform) on public.review_comments to authenticated;

-- ───────────────────────────────────────────── review_versions: the 'profile' format
-- The inline check from 20261227170000 is auto-named review_versions_format_check (table_column_check). Dropped
-- without "if exists": if the name were different this fails instead of leaving the old check in place.
alter table public.review_versions drop constraint review_versions_format_check;
alter table public.review_versions
  add constraint review_versions_format_check
  check (format in ('post', 'carousel', 'reel', 'story', 'text', 'photo', 'photos', 'image', 'images', 'video',
    'document', 'poll', 'thread', 'link', 'profile'));

-- ───────────────────────────────────────────── review_posts: what a profile item holds
alter table public.review_posts
  add constraint review_posts_profile_content_check
  check (
    kind = 'post'
    or (
      goes_live_at is null
      and jsonb_array_length(media) <= case when profile_part = 'bio' then 0 else 1 end
      and not jsonb_path_exists(media, '$[*] ? (@.type != "image")')
    )
  );
grant update (profile_part) on public.review_posts to authenticated;

-- ───────────────────────────────────────────── a profile item's version
create or replace function public.review_versions_check_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_kind text;
  v_part text;
begin
  select p.kind, p.profile_part into v_kind, v_part from public.review_posts p where p.id = new.post_id;
  if v_kind = 'profile' then
    if new.format <> 'profile' then
      raise exception 'profile_format' using errcode = '23514';
    end if;
    if v_part = 'banner' and new.platform in ('instagram', 'tiktok') then
      raise exception 'profile_part_platform' using errcode = '23514';
    end if;
    -- One platform per profile item (rows inserted earlier in the same statement count too).
    if exists (select 1 from public.review_versions v where v.post_id = new.post_id and v.platform <> new.platform) then
      raise exception 'profile_one_platform' using errcode = '23514';
    end if;
  elsif new.format = 'profile' then
    raise exception 'profile_format' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.review_versions_check_kind() from public, anon, authenticated;
create trigger review_versions_check_kind
  before insert or update on public.review_versions
  for each row execute function public.review_versions_check_kind();

-- A profile item's part changes: a banner can't go to Instagram or TikTok.
create or replace function public.review_posts_check_part()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'profile' and new.profile_part = 'banner'
     and exists (select 1 from public.review_versions v
                 where v.post_id = new.id and v.platform in ('instagram', 'tiktok'))
  then
    raise exception 'profile_part_platform' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.review_posts_check_part() from public, anon, authenticated;
create trigger review_posts_check_part
  before update of profile_part on public.review_posts
  for each row execute function public.review_posts_check_part();

-- ───────────────────────────────────────────── back to "To review": + a change of profile part
-- Same as 20261227170000 (security definer: the team may not write a version's status) with profile_part added to
-- what sends every version back.
create or replace function public.review_posts_reset_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caption_changed boolean := new.caption is distinct from old.caption;
  media_changed boolean := new.media is distinct from old.media;
  all_changed boolean := (new.title, new.goes_live_at, new.profile_part)
                         is distinct from (old.title, old.goes_live_at, old.profile_part);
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
 * As in 20261227170000, plus: profile_part is written (profile items only), a profile item never gets a date, and
 * the versions turned off are deleted before the post is updated.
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
  v_kind text;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if jsonb_typeof(p_versions) <> 'array' then
    raise exception 'bad_versions' using errcode = '22023';
  end if;

  select coalesce(array_agg(e ->> 'platform'), '{}') into v_platforms
    from jsonb_array_elements(p_versions) e;

  if p_is_new then
    v_kind := coalesce(p_post ->> 'kind', 'post');
    insert into public.review_posts
      (id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind, profile_part)
    values (
      v_id,
      (p_post ->> 'client_id')::uuid,
      (p_post ->> 'review_link_id')::uuid,
      p_post ->> 'title',
      coalesce(p_post ->> 'caption', ''),
      coalesce(p_post -> 'media', '[]'::jsonb),
      case when v_kind = 'profile' then null else (p_post ->> 'goes_live_at')::timestamptz end,
      coalesce(p_post ->> 'status', 'draft'),
      v_kind,
      case when v_kind = 'profile' then p_post ->> 'profile_part' end
    );
  else
    select p.kind into v_kind from public.review_posts p where p.id = v_id;
    if v_kind is null then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
    -- First the versions turned off, so the post's new part is checked against the platform it keeps.
    delete from public.review_versions where post_id = v_id and platform <> all (v_platforms);
    -- Always written (also when only a version changed), so updated_at says when it was last saved.
    update public.review_posts
       set review_link_id = (p_post ->> 'review_link_id')::uuid,
           title = p_post ->> 'title',
           caption = coalesce(p_post ->> 'caption', ''),
           media = coalesce(p_post -> 'media', '[]'::jsonb),
           goes_live_at = case when v_kind = 'profile' then null
                               else (p_post ->> 'goes_live_at')::timestamptz end,
           status = coalesce(p_post ->> 'status', 'draft'),
           profile_part = case when v_kind = 'profile'
                               then coalesce(p_post ->> 'profile_part', profile_part) end
     where id = v_id;
  end if;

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
