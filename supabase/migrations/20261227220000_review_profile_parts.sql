-- Overnight run, Part 1.1 (15 Dec 2026): one profile setup item holds every part of one platform's profile, so the
-- client sees and approves the profile as a whole ("Approve the profile"), not a banner here and a bio there.
--   LinkedIn / Facebook / X: banner (cover photo / header) + profile picture + bio
--   Instagram / TikTok:      profile picture + bio
-- Each part is optional (at least one is filled in the editor); a part left empty stays as it is on the platform.
--
-- review_posts  kind = 'profile':
--   - the bio is the main caption (as before);
--   - the banner and the profile picture are the main media, each image tagged with "part": "banner" | "avatar";
--   - at most one of each, images only, no date; no banner on Instagram or TikTok (trigger, it needs the version).
--   - profile_part is dropped (the media says which image is which).
-- Existing one-part items keep their one part: a banner / avatar item's image gets that part tag, a bio item keeps
-- its caption. Items aren't merged (two items for the same platform stay two items; the team can delete one).
--
-- Statement order: tag the media, drop the triggers and checks that read profile_part, drop the column, add the new
-- check and triggers, then redefine the two functions that wrote or read profile_part.

-- ───────────────────────────────────────────── 1. tag existing images with their part
-- Without the triggers: tagging isn't an edit, so an approved profile stays approved and keeps its updated_at.
alter table public.review_posts disable trigger review_posts_reset_versions;
alter table public.review_posts disable trigger review_posts_set_updated_at;
update public.review_posts p
   set media = (
     select coalesce(jsonb_agg(m || jsonb_build_object('part', p.profile_part) order by i), '[]'::jsonb)
       from jsonb_array_elements(p.media) with ordinality as e(m, i)
   )
 where p.kind = 'profile'
   and p.profile_part in ('banner', 'avatar')
   and jsonb_array_length(p.media) > 0;
alter table public.review_posts enable trigger review_posts_reset_versions;
alter table public.review_posts enable trigger review_posts_set_updated_at;

-- ───────────────────────────────────────────── 2. what read profile_part
-- The trigger is "before update of profile_part": it depends on the column, so it goes before the column does.
drop trigger review_posts_check_part on public.review_posts;
drop function public.review_posts_check_part();
alter table public.review_posts drop constraint review_posts_profile_content_check;
alter table public.review_posts drop constraint review_posts_kind_profile_part_check;
-- Also drops its own inline check (review_posts_profile_part_check) and the column grants.
alter table public.review_posts drop column profile_part;

-- ───────────────────────────────────────────── 3. what a profile item holds
-- No subqueries in a check, so the two images are checked by position (at most two). coalesce: a missing "part"
-- would be NULL, and a NULL check passes.
alter table public.review_posts
  add constraint review_posts_profile_content_check
  check (
    kind = 'post'
    or (
      goes_live_at is null
      and jsonb_array_length(media) <= 2
      and not jsonb_path_exists(media, '$[*] ? (@.type != "image")')
      and (jsonb_array_length(media) < 1 or coalesce(media -> 0 ->> 'part', '') in ('banner', 'avatar'))
      and (jsonb_array_length(media) < 2
           or (coalesce(media -> 1 ->> 'part', '') in ('banner', 'avatar')
               and media -> 1 ->> 'part' <> media -> 0 ->> 'part'))
    )
  );

-- A profile item's version: format 'profile', one platform, and no banner on Instagram / TikTok.
create or replace function public.review_versions_check_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_kind text;
  v_banner boolean;
begin
  select p.kind, jsonb_path_exists(p.media, '$[*] ? (@.part == "banner")')
    into v_kind, v_banner
    from public.review_posts p where p.id = new.post_id;
  if v_kind = 'profile' then
    if new.format <> 'profile' then
      raise exception 'profile_format' using errcode = '23514';
    end if;
    if v_banner and new.platform in ('instagram', 'tiktok') then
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
-- The trigger review_versions_check_kind (20261227180000) keeps calling this function.

-- A profile item's media changes: a banner can't go to Instagram or TikTok. save_review_post deletes the versions
-- turned off before it updates the post, so moving a LinkedIn profile to Instagram (banner removed) passes.
create or replace function public.review_posts_check_banner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'profile'
     and jsonb_path_exists(new.media, '$[*] ? (@.part == "banner")')
     and exists (select 1 from public.review_versions v
                 where v.post_id = new.id and v.platform in ('instagram', 'tiktok'))
  then
    raise exception 'profile_part_platform' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.review_posts_check_banner() from public, anon, authenticated;
create trigger review_posts_check_banner
  before update of media on public.review_posts
  for each row execute function public.review_posts_check_banner();

-- ───────────────────────────────────────────── 4. back to "To review" (without profile_part)
-- Same as 20261227180000 minus profile_part: a profile item's parts are its caption (bio) and media (images), which
-- already send its one version back.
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

-- ───────────────────────────────────────────── 5. save a post and its versions together (without profile_part)
/**
 * As in 20261227180000, without profile_part.
 * p_post: { id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind }.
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
      (id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind)
    values (
      v_id,
      (p_post ->> 'client_id')::uuid,
      (p_post ->> 'review_link_id')::uuid,
      p_post ->> 'title',
      coalesce(p_post ->> 'caption', ''),
      coalesce(p_post -> 'media', '[]'::jsonb),
      case when v_kind = 'profile' then null else (p_post ->> 'goes_live_at')::timestamptz end,
      coalesce(p_post ->> 'status', 'draft'),
      v_kind
    );
  else
    select p.kind into v_kind from public.review_posts p where p.id = v_id;
    if v_kind is null then
      raise exception 'post_not_found' using errcode = 'P0002';
    end if;
    -- First the versions turned off, so the post's new media is checked against the platform it keeps.
    delete from public.review_versions where post_id = v_id and platform <> all (v_platforms);
    -- Always written (also when only a version changed), so updated_at says when it was last saved.
    update public.review_posts
       set review_link_id = (p_post ->> 'review_link_id')::uuid,
           title = p_post ->> 'title',
           caption = coalesce(p_post ->> 'caption', ''),
           media = coalesce(p_post -> 'media', '[]'::jsonb),
           goes_live_at = case when v_kind = 'profile' then null
                               else (p_post ->> 'goes_live_at')::timestamptz end,
           status = coalesce(p_post ->> 'status', 'draft')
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
