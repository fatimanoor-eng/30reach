-- Review polish round (16 Dec 2026), from real use.
--
-- 1. review_versions.sound      TikTok's sound line ("original sound", a song's name), optional. Changing it sends an
--                               approved version back to "To review", like any other content (review_versions_reset).
--                               save_review_post() writes it.
-- 2. review_comments.mentions   the team members a team note @mentions (picked in the composer); each one gets an
--                               in-app notification (type 'mention'), linking to the post. Email stays on the shelf.
-- 3. review_comments.client_key_hash / edited_at
--                               the client's own notes: review-public stores sha256(device key) with each client note,
--                               so that device (and only it) can edit or delete the note while it is in the current
--                               round and the team hasn't replied. edited_at says it was changed. Written only by
--                               review-public (service role); the team can't write either column.
-- 4. delete_review_link(p_link) a link and every post on it in one go (the browser removes the posts' files first).
--                               Before, deleting a link kept its posts (review_link_id set null).

-- ───────────────────────────────────────────── 1. TikTok's sound line
alter table public.review_versions
  add column sound text;
alter table public.review_versions
  add constraint review_versions_sound_check
    check (sound is null or (char_length(sound) between 1 and 150 and sound = btrim(sound)));
grant insert (sound), update (sound) on public.review_versions to authenticated;

-- Back to "To review" when the version's own content changes (now with its sound).
create or replace function public.review_versions_reset()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('approved', 'changes')
     and new.status = old.status
     and (new.format, new.caption, new.media, new.poll, new.thread, new.link, new.sound)
         is distinct from
         (old.format, old.caption, old.media, old.poll, old.thread, old.link, old.sound)
  then
    new.status := 'to_review';
    new.changed_after_approval := old.status = 'approved';
  end if;
  return new;
end;
$$;

/**
 * As in 20261227220000, with each version's sound.
 * p_post: { id, client_id, review_link_id, title, caption, media, goes_live_at, status, kind }.
 * p_versions: [{ platform, format, caption, media, poll, thread, link, sound, position }]; caption / media null = main.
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

  insert into public.review_versions
    (post_id, platform, format, caption, media, poll, thread, link, sound, position)
  select v_id,
         e ->> 'platform',
         e ->> 'format',
         e ->> 'caption',
         case when jsonb_typeof(e -> 'media') = 'array' then e -> 'media' end,
         case when jsonb_typeof(e -> 'poll') = 'object' then e -> 'poll' end,
         case when jsonb_typeof(e -> 'thread') = 'array' then e -> 'thread' else '[]'::jsonb end,
         case when jsonb_typeof(e -> 'link') = 'object' then e -> 'link' end,
         nullif(btrim(coalesce(e ->> 'sound', '')), ''),
         coalesce((e ->> 'position')::int, 0)
    from jsonb_array_elements(p_versions) e
  on conflict (post_id, platform) do update
     set format = excluded.format,
         caption = excluded.caption,
         media = excluded.media,
         poll = excluded.poll,
         thread = excluded.thread,
         link = excluded.link,
         sound = excluded.sound,
         position = excluded.position;
end;
$$;
revoke all on function public.save_review_post(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_review_post(jsonb, jsonb, boolean) to authenticated;

-- ───────────────────────────────────────────── 2. @mentions in team notes
alter table public.review_comments
  add column mentions uuid[] not null default '{}',
  add column edited_at timestamptz,
  add column client_key_hash text;
alter table public.review_comments
  add constraint review_comments_mentions_check check (cardinality(mentions) <= 20),
  -- sha256 in hex; only on client notes.
  add constraint review_comments_client_key_check check (
    client_key_hash is null or (author_kind = 'client' and client_key_hash ~ '^[0-9a-f]{64}$')
  );
-- The team picks who it mentions; client_key_hash and edited_at are review-public's (service role) only.
grant insert (mentions) on public.review_comments to authenticated;

-- Each person mentioned in a team note (de-duplicated, never the author, never a removed person) gets an in-app
-- notification that opens the post. A client note never mentions anyone.
create or replace function public.review_comments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post record;
  v_title text;
begin
  if new.author_kind <> 'team' or cardinality(new.mentions) = 0 then
    return null;
  end if;
  select p.id, p.client_id, p.review_link_id, p.title, p.caption into v_post
    from public.review_posts p where p.id = new.post_id;
  if not found then
    return null;
  end if;
  v_title := left(coalesce(nullif(btrim(v_post.title), ''),
                           nullif(btrim(split_part(v_post.caption, E'\n', 1)), ''),
                           'A Review post'), 200);
  insert into public.notifications
    (recipient_id, actor_id, client_id, type, comment_id, title, detail, link, dedupe_key)
  select p.id, new.created_by, v_post.client_id, 'mention', new.id, v_title,
         left(regexp_replace(new.body, '\s+', ' ', 'g'), 140),
         '/review/' || coalesce(v_post.review_link_id::text, 'drafts') || '/' || v_post.id,
         'mention:' || new.id
    from public.profiles p
   where p.id = any(new.mentions)
     and p.id is distinct from new.created_by
     and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;
  return null;
end;
$$;
revoke all on function public.review_comments_notify() from public, anon, authenticated;
create trigger review_comments_notify
  after insert on public.review_comments
  for each row execute function public.review_comments_notify();

-- ───────────────────────────────────────────── 4. delete a link with its posts
/**
 * The team deletes a link: its posts (with their versions and notes) and the link (its rounds go with it), in one
 * transaction. Returns how many posts went. The browser removes the posts' files from review-media first.
 */
create or replace function public.delete_review_link(p_link uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_posts integer;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if not exists (select 1 from public.review_links where id = p_link) then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
  delete from public.review_posts where review_link_id = p_link;
  get diagnostics v_posts = row_count;
  delete from public.review_links where id = p_link;
  return v_posts;
end;
$$;
revoke all on function public.delete_review_link(uuid) from public, anon;
grant execute on function public.delete_review_link(uuid) to authenticated;
