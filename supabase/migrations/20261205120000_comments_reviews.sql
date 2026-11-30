-- Notifications N2 + N3 (30 Nov 2026). Team only; client comments and client links come later.
-- See docs/STATUS.md › Notifications N2 / N3.
--
-- N2  card_comments   comments on a calendar card (Figma 20b / M25): one level of replies (parent_id),
--                     @mentions (mentions = the people picked in the composer), Resolve on a thread.
--     idea_comments   + mentions.
--     Triggers write the notifications (never for the person who acted, only to active team members):
--       mention → each person mentioned · reply → the author of the comment replied to ·
--       comment → a card's maker and its open reviewers (top-level comments) / an idea's maker.
-- N3  card_reviews    "Send to someone" (Figma 20d): who was asked to approve / have a look, with an
--                     optional note. Written only through send_card(), which also notifies them
--                     (card_sent). Approving the card (status → approved, by anyone) closes its reviews.

-- ───────────────────────────────────────────── card_comments
create table public.card_comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.calendar_cards on delete cascade,
  parent_id uuid references public.card_comments on delete cascade,
  author_id uuid default auth.uid() references public.profiles on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index card_comments_card_idx on public.card_comments (card_id, created_at);
create index card_comments_parent_idx on public.card_comments (parent_id);

alter table public.card_comments enable row level security;
grant select, delete on public.card_comments to authenticated;
-- author_id and created_at come from their defaults; resolving is the only change after posting.
grant insert (card_id, parent_id, body, mentions) on public.card_comments to authenticated;
grant update (resolved_at, resolved_by) on public.card_comments to authenticated;
grant select, insert, update, delete on public.card_comments to service_role;

create policy "team: read" on public.card_comments
  for select to authenticated using ((select public.is_team()));
create policy "team: post as yourself" on public.card_comments
  for insert to authenticated
  with check ((select public.is_team()) and author_id = (select auth.uid()));
create policy "team: resolve" on public.card_comments
  for update to authenticated
  using ((select public.is_team())) with check ((select public.is_team()));
create policy "own: delete" on public.card_comments
  for delete to authenticated using (author_id = (select auth.uid()) and (select public.is_team()));

-- Before insert: a reply belongs to a top-level comment on the same card; mentions are de-duplicated;
-- a new comment is never resolved. Errors: bad_parent (22023).
create function public.card_comments_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p record;
begin
  if new.parent_id is not null then
    select card_id, parent_id into p from public.card_comments where id = new.parent_id;
    if not found or p.card_id <> new.card_id or p.parent_id is not null then
      raise exception 'bad_parent' using errcode = '22023';
    end if;
  end if;
  new.mentions := coalesce((select array_agg(distinct m) from unnest(new.mentions) m), '{}');
  new.body := btrim(new.body);
  new.resolved_at := null;
  new.resolved_by := null;
  new.created_at := now();
  return new;
end;
$$;
create trigger card_comments_check
  before insert on public.card_comments
  for each row execute function public.card_comments_check();

-- Resolving: only top-level comments; resolved_by is whoever pressed it.
create function public.card_comments_resolve()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is not null then
    new.resolved_at := null;
    new.resolved_by := null;
  elsif new.resolved_at is null then
    new.resolved_by := null;
  else
    new.resolved_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger card_comments_resolve
  before update on public.card_comments
  for each row execute function public.card_comments_resolve();

-- ───────────────────────────────────────────── idea_comments: mentions
-- Nullable on purpose: restore_idea (Undo) re-inserts older snapshots that have no mentions key.
alter table public.idea_comments
  add column mentions uuid[] default '{}' check (mentions is null or cardinality(mentions) <= 20);

-- ───────────────────────────────────────────── card_reviews (N3)
create table public.card_reviews (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.calendar_cards on delete cascade,
  reviewer_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('approve', 'look')),
  note text check (note is null or char_length(note) <= 300),
  requested_by uuid references public.profiles on delete set null,
  requested_at timestamptz not null default now(),
  done_at timestamptz,
  unique (card_id, reviewer_id)
);
create index card_reviews_reviewer_idx on public.card_reviews (reviewer_id) where done_at is null;

alter table public.card_reviews enable row level security;
grant select on public.card_reviews to authenticated;
grant select, insert, update, delete on public.card_reviews to service_role;
create policy "team: read" on public.card_reviews
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── notifications from comments
-- security definer: writes notifications (people can't insert them). Skips the person who acted,
-- removed people, and anyone already notified about this comment (a mention beats a reply / comment).
create function public.card_comments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_link text;
  v_excerpt text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 140);
  v_parent_author uuid;
  v_done uuid[];
begin
  select id, client_id, title, date, created_by into c
    from public.calendar_cards where id = new.card_id;
  if not found then
    return null;
  end if;
  v_link := '/calendar?date=' || c.date || '&card=' || c.id || '&comment=' || new.id;
  v_done := array_remove(new.mentions || new.author_id, null);

  insert into public.notifications
    (recipient_id, actor_id, client_id, type, card_id, comment_id, title, detail, link, dedupe_key)
  select p.id, new.author_id, c.client_id, 'mention', c.id, new.id, left(c.title, 200), v_excerpt,
         v_link, 'mention:' || new.id
    from public.profiles p
   where p.id = any(new.mentions) and p.id is distinct from new.author_id and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;

  if new.parent_id is not null then
    select author_id into v_parent_author from public.card_comments where id = new.parent_id;
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, card_id, comment_id, title, detail, link, dedupe_key)
    select p.id, new.author_id, c.client_id, 'reply', c.id, new.id, left(c.title, 200), v_excerpt,
           v_link, 'reply:' || new.id
      from public.profiles p
     where p.id = v_parent_author and not (p.id = any(v_done)) and p.disabled_at is null
    on conflict (recipient_id, dedupe_key) do nothing;
  else
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, card_id, comment_id, title, detail, link, dedupe_key)
    select p.id, new.author_id, c.client_id, 'comment', c.id, new.id, left(c.title, 200), v_excerpt,
           v_link, 'comment:' || new.id
      from public.profiles p
     where p.disabled_at is null
       and not (p.id = any(v_done))
       and (p.id = c.created_by
            or p.id in (select r.reviewer_id from public.card_reviews r
                         where r.card_id = c.id and r.done_at is null))
    on conflict (recipient_id, dedupe_key) do nothing;
  end if;
  return null;
end;
$$;
create trigger card_comments_notify
  after insert on public.card_comments
  for each row execute function public.card_comments_notify();

-- Ideas have no title: the first line of the note, else the saved post's brand, else "an idea".
create function public.idea_comments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  i record;
  v_title text;
  v_link text;
  v_mentions uuid[] := coalesce(new.mentions, '{}');
  v_excerpt text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 140);
begin
  -- Undo (restore_idea) puts back old comments: never notify about those again.
  if new.created_at < now() - interval '1 minute' then
    return null;
  end if;
  select id, client_id, created_by, note, source_snapshot into i
    from public.ideas where id = new.idea_id;
  if not found then
    return null;
  end if;
  v_title := left(coalesce(nullif(btrim(split_part(coalesce(i.note, ''), E'\n', 1)), ''),
                           nullif(i.source_snapshot ->> 'brand', ''), 'an idea'), 200);
  v_link := '/ideas?idea=' || i.id;

  insert into public.notifications
    (recipient_id, actor_id, client_id, type, idea_id, comment_id, title, detail, link, dedupe_key)
  select p.id, new.author_id, i.client_id, 'mention', i.id, new.id, v_title, v_excerpt, v_link,
         'mention:' || new.id
    from public.profiles p
   where p.id = any(v_mentions) and p.id is distinct from new.author_id and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;

  insert into public.notifications
    (recipient_id, actor_id, client_id, type, idea_id, comment_id, title, detail, link, dedupe_key)
  select p.id, new.author_id, i.client_id, 'comment', i.id, new.id, v_title, v_excerpt, v_link,
         'comment:' || new.id
    from public.profiles p
   where p.id = i.created_by and p.id is distinct from new.author_id
     and not (p.id = any(v_mentions)) and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;
  return null;
end;
$$;
create trigger idea_comments_notify
  after insert on public.idea_comments
  for each row execute function public.idea_comments_notify();

-- ───────────────────────────────────────────── send_card (N3, Figma 20d)
-- Ask people to approve the card or have a look, with an optional note. Sending again to the same
-- person replaces their request (and notifies them again). You can't send to yourself or to removed
-- people (they're skipped). Returns how many were asked.
-- Errors: not_team (42501) · bad_input (22023) · card_not_found (P0002) · no_people (22023)
create function public.send_card(p_card uuid, p_people uuid[], p_kind text, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_me uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_count integer;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if p_kind not in ('approve', 'look') or char_length(coalesce(v_note, '')) > 300
     or cardinality(coalesce(p_people, '{}')) > 10 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select id, client_id, title, date into c from public.calendar_cards where id = p_card;
  if not found then
    raise exception 'card_not_found' using errcode = 'P0002';
  end if;

  with people as (
    select p.id from public.profiles p
     where p.id = any(p_people) and p.id is distinct from v_me and p.disabled_at is null
  ), saved as (
    insert into public.card_reviews (card_id, reviewer_id, kind, note, requested_by, requested_at, done_at)
    select c.id, people.id, p_kind, v_note, v_me, now(), null from people
    on conflict (card_id, reviewer_id) do update
      set kind = excluded.kind, note = excluded.note, requested_by = excluded.requested_by,
          requested_at = excluded.requested_at, done_at = null
    returning id, reviewer_id
  ), sent as (
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, card_id, title, detail, link, dedupe_key)
    select saved.reviewer_id, v_me, c.client_id, 'card_sent', c.id, left(c.title, 200), p_kind,
           '/calendar?date=' || c.date || '&card=' || c.id,
           'card_sent:' || saved.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
      from saved
    on conflict (recipient_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from saved;

  if v_count = 0 then
    raise exception 'no_people' using errcode = '22023';
  end if;
  return v_count;
end;
$$;
revoke execute on function public.send_card(uuid, uuid[], text, text) from public, anon;
grant execute on function public.send_card(uuid, uuid[], text, text) to authenticated;

-- Approving the card (Approve, or the Approved pill) closes its review requests.
create function public.calendar_cards_close_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update public.card_reviews set done_at = now() where card_id = new.id and done_at is null;
  end if;
  return null;
end;
$$;
create trigger calendar_cards_close_reviews
  after update of status on public.calendar_cards
  for each row execute function public.calendar_cards_close_reviews();

-- Trigger functions aren't meant to be called directly.
revoke execute on function public.card_comments_notify() from public, anon, authenticated;
revoke execute on function public.idea_comments_notify() from public, anon, authenticated;
revoke execute on function public.calendar_cards_close_reviews() from public, anon, authenticated;
