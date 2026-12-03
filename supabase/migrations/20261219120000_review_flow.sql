-- Review flow, from the live review test (3 Dec 2026). Batch A. See docs/STATUS.md › Review flow.
--
-- notifications     + note: the person's own words, shown under the row ("Love the dark cover.").
--                   Requests carry the requester's note (send_visual, send_card, asked again after an edit);
--                   answers carry the reviewer's (approve_visual, request_visual_changes).
--                   Answers reuse type card_sent (the "Reviews" setting) with detail 'approved' / 'changes'.
-- visuals           status + 'changes_requested'; changes_by / changes_at / changes_note
--                   ("Changes requested by Hamza: '…'"). The author edits, then sends it again.
-- send_visual()     + refuses the people asked to review it (reviewer_cannot_send): a reviewer answers with
--                   Approve or Request changes, never by sending the post back.
-- approve_visual()  + tells the people who asked (with the note).
-- request_visual_changes()  status → changes_requested with a note (required); closes the requests (the
--                   post's and its card's); tells the people who asked.
-- visual_comments   comments on a Studio post, like card_comments (one level of replies, @mentions, Resolve);
--                   notifications link to /studio/{id}?comment={id}.

-- ───────────────────────────────────────────── notifications: the note
alter table public.notifications
  add column note text check (note is null or char_length(note) <= 300);

-- ───────────────────────────────────────────── visuals: changes requested
alter table public.visuals drop constraint if exists visuals_status_check;
alter table public.visuals
  add constraint visuals_status_check
    check (status in ('draft', 'in_review', 'changes_requested', 'approved', 'posted')),
  add column changes_by uuid references public.profiles on delete set null,
  add column changes_at timestamptz,
  add column changes_note text check (changes_note is null or char_length(changes_note) <= 300);

-- ───────────────────────────────────────────── send_visual (replaced)
-- Errors: not_team (42501) · bad_input (22023) · visual_not_found (P0002) · visual_posted (P0001) ·
-- reviewer_cannot_send (42501) · no_people (22023). Returns how many were asked.
create or replace function public.send_visual(p_visual uuid, p_people uuid[], p_kind text, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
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
  select id, client_id, title, status, changes_by into v from public.visuals where id = p_visual;
  if not found then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
  end if;
  -- The people asked answer with Approve / Request changes; they never send it back for review.
  if exists (select 1 from public.visual_reviews r
              where r.visual_id = v.id and r.reviewer_id = v_me and r.done_at is null)
     or (v.status = 'changes_requested' and v.changes_by = v_me) then
    raise exception 'reviewer_cannot_send' using errcode = '42501';
  end if;

  with people as (
    select p.id from public.profiles p
     where p.id = any(p_people) and p.id is distinct from v_me and p.disabled_at is null
  ), saved as (
    insert into public.visual_reviews (visual_id, reviewer_id, kind, note, requested_by, requested_at, done_at)
    select v.id, people.id, p_kind, v_note, v_me, now(), null from people
    on conflict (visual_id, reviewer_id) do update
      set kind = excluded.kind, note = excluded.note, requested_by = excluded.requested_by,
          requested_at = excluded.requested_at, done_at = null
    returning id, reviewer_id
  ), sent as (
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, card_id, title, detail, note, link, dedupe_key)
    select saved.reviewer_id, v_me, v.client_id, 'card_sent', null,
           left(coalesce(nullif(v.title, ''), 'A Studio post'), 200), p_kind, v_note, '/studio/' || v.id,
           'visual_sent:' || saved.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
      from saved
    on conflict (recipient_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from saved;

  if v_count = 0 then
    raise exception 'no_people' using errcode = '22023';
  end if;
  update public.visuals
     set status = 'in_review', approved_by = null, approved_at = null, approval_note = null,
         changes_by = null, changes_at = null, changes_note = null
   where id = v.id;
  return v_count;
end;
$$;

-- ───────────────────────────────────────────── answers go back to the people who asked
-- One notification per person who asked (open requests), never to the person answering.
create function public.visual_answer_notify(p_visual uuid, p_detail text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications
    (recipient_id, actor_id, client_id, type, card_id, title, detail, note, link, dedupe_key)
  select distinct on (r.requested_by)
         r.requested_by, auth.uid(), v.client_id, 'card_sent', null,
         left(coalesce(nullif(v.title, ''), 'A Studio post'), 200), p_detail, p_note, '/studio/' || v.id,
         'visual_answer:' || v.id || ':' || r.requested_by || ':'
           || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
    from public.visual_reviews r
    join public.visuals v on v.id = r.visual_id
    join public.profiles p on p.id = r.requested_by and p.disabled_at is null
   where r.visual_id = p_visual and r.done_at is null
     and r.requested_by is distinct from auth.uid()
  on conflict (recipient_id, dedupe_key) do nothing;
end;
$$;
revoke execute on function public.visual_answer_notify(uuid, text, text) from public, anon, authenticated;

-- ───────────────────────────────────────────── approve_visual (replaced)
create or replace function public.approve_visual(p_visual uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select id, card_id, status into v from public.visuals where id = p_visual;
  if not found then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
  end if;
  perform public.visual_answer_notify(v.id, 'approved', v_note);
  update public.visuals
     set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_note = v_note,
         changes_by = null, changes_at = null, changes_note = null
   where id = v.id;
  update public.visual_reviews set done_at = now() where visual_id = v.id and done_at is null;
  -- Sent together with its card: approving one approves both.
  if v.card_id is not null and exists (
    select 1 from public.card_reviews r where r.card_id = v.card_id and r.done_at is null
  ) then
    update public.calendar_cards set status = 'approved'
     where id = v.card_id and status not in ('approved', 'posted');
  end if;
end;
$$;

-- ───────────────────────────────────────────── request_visual_changes
-- Errors: not_team (42501) · bad_input (22023, the note is required) · visual_not_found (P0002) ·
-- visual_posted (P0001) · not_in_review (P0001).
create function public.request_visual_changes(p_visual uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select id, card_id, status into v from public.visuals where id = p_visual;
  if not found then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
  end if;
  if v.status not in ('in_review', 'approved') then
    raise exception 'not_in_review' using errcode = 'P0001';
  end if;
  perform public.visual_answer_notify(v.id, 'changes', v_note);
  update public.visuals
     set status = 'changes_requested', changes_by = auth.uid(), changes_at = now(), changes_note = v_note,
         approved_by = null, approved_at = null, approval_note = null
   where id = v.id;
  update public.visual_reviews set done_at = now() where visual_id = v.id and done_at is null;
  if v.card_id is not null then
    update public.card_reviews set done_at = now() where card_id = v.card_id and done_at is null;
  end if;
end;
$$;
revoke execute on function public.request_visual_changes(uuid, text) from public, anon;
grant execute on function public.request_visual_changes(uuid, text) to authenticated;

-- ───────────────────────────────────────────── asked again after an edit: with the note (replaced)
create or replace function public.visuals_review_again()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (old.status = 'approved' and new.status = 'in_review'
          and new.spec is distinct from old.spec) then
    return null;
  end if;
  with again as (
    update public.visual_reviews
       set done_at = null, requested_at = now(), requested_by = auth.uid()
     where visual_id = new.id and reviewer_id is distinct from auth.uid()
    returning id, reviewer_id, kind, note
  )
  insert into public.notifications
    (recipient_id, actor_id, client_id, type, card_id, title, detail, note, link, dedupe_key)
  select again.reviewer_id, auth.uid(), new.client_id, 'card_sent', null,
         left(coalesce(nullif(new.title, ''), 'A Studio post'), 200), again.kind, again.note,
         '/studio/' || new.id,
         'visual_sent:' || again.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
    from again
    join public.profiles p on p.id = again.reviewer_id and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;
  return null;
end;
$$;

-- ───────────────────────────────────────────── send_card: the note in the notification (replaced)
create or replace function public.send_card(p_card uuid, p_people uuid[], p_kind text, p_note text default null)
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
      (recipient_id, actor_id, client_id, type, card_id, title, detail, note, link, dedupe_key)
    select saved.reviewer_id, v_me, c.client_id, 'card_sent', c.id, left(c.title, 200), p_kind, v_note,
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

-- ───────────────────────────────────────────── a card sent again: its visual leaves "changes requested"
create or replace function public.card_reviews_send_visual()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select id, status into v from public.visuals where card_id = new.card_id;
  if not found or v.status = 'posted' then
    return null;
  end if;
  insert into public.visual_reviews (visual_id, reviewer_id, kind, note, requested_by, requested_at, done_at)
  values (v.id, new.reviewer_id, new.kind, new.note, new.requested_by, new.requested_at, null)
  on conflict (visual_id, reviewer_id) do update
    set kind = excluded.kind, note = excluded.note, requested_by = excluded.requested_by,
        requested_at = excluded.requested_at, done_at = null;
  update public.visuals
     set status = 'in_review', approved_by = null, approved_at = null, approval_note = null,
         changes_by = null, changes_at = null, changes_note = null
   where id = v.id and status <> 'in_review';
  return null;
end;
$$;

-- Approving a card approves its visual (also one that came back with changes); Posted posts it.
create or replace function public.calendar_cards_close_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update public.card_reviews set done_at = now() where card_id = new.id and done_at is null;
    update public.visuals
       set status = 'approved', approved_by = auth.uid(), approved_at = now(),
           changes_by = null, changes_at = null, changes_note = null
     where card_id = new.id and status in ('draft', 'in_review', 'changes_requested');
    update public.visual_reviews r set done_at = now()
      from public.visuals v
     where v.card_id = new.id and r.visual_id = v.id and r.done_at is null;
  end if;
  if new.status = 'posted' and old.status is distinct from 'posted' then
    update public.visuals set status = 'posted' where card_id = new.id and status <> 'posted';
  end if;
  return null;
end;
$$;

-- ───────────────────────────────────────────── visual_comments (like card_comments)
create table public.visual_comments (
  id uuid primary key default gen_random_uuid(),
  visual_id uuid not null references public.visuals on delete cascade,
  parent_id uuid references public.visual_comments on delete cascade,
  author_id uuid default auth.uid() references public.profiles on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
create index visual_comments_visual_idx on public.visual_comments (visual_id, created_at);
create index visual_comments_parent_idx on public.visual_comments (parent_id);

alter table public.visual_comments enable row level security;
grant select, delete on public.visual_comments to authenticated;
grant insert (visual_id, parent_id, body, mentions) on public.visual_comments to authenticated;
grant update (resolved_at, resolved_by) on public.visual_comments to authenticated;
grant select, insert, update, delete on public.visual_comments to service_role;

-- The post must be one you can see (visuals RLS); team only.
create policy "team: read" on public.visual_comments
  for select to authenticated
  using ((select public.is_team()) and exists (select 1 from public.visuals v where v.id = visual_id));
create policy "team: post as yourself" on public.visual_comments
  for insert to authenticated
  with check ((select public.is_team()) and author_id = (select auth.uid())
              and exists (select 1 from public.visuals v where v.id = visual_id));
create policy "team: resolve" on public.visual_comments
  for update to authenticated
  using ((select public.is_team())) with check ((select public.is_team()));
create policy "own: delete" on public.visual_comments
  for delete to authenticated using (author_id = (select auth.uid()) and (select public.is_team()));

create function public.visual_comments_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p record;
begin
  if new.parent_id is not null then
    select visual_id, parent_id into p from public.visual_comments where id = new.parent_id;
    if not found or p.visual_id <> new.visual_id or p.parent_id is not null then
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
revoke execute on function public.visual_comments_check() from public, anon, authenticated;
create trigger visual_comments_check
  before insert on public.visual_comments
  for each row execute function public.visual_comments_check();

create function public.visual_comments_resolve()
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
revoke execute on function public.visual_comments_resolve() from public, anon, authenticated;
create trigger visual_comments_resolve
  before update on public.visual_comments
  for each row execute function public.visual_comments_resolve();

-- mention → each person mentioned · reply → the author replied to · comment → the post's maker, the people
-- asked to review it (open) and the people who asked. Never the person who wrote it.
create function public.visual_comments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_title text;
  v_link text;
  v_excerpt text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 140);
  v_parent_author uuid;
  v_done uuid[];
begin
  select id, client_id, title, created_by into v from public.visuals where id = new.visual_id;
  if not found then
    return null;
  end if;
  v_title := left(coalesce(nullif(v.title, ''), 'A Studio post'), 200);
  v_link := '/studio/' || v.id || '?comment=' || new.id;
  v_done := array_remove(new.mentions || new.author_id, null);

  insert into public.notifications
    (recipient_id, actor_id, client_id, type, comment_id, title, detail, link, dedupe_key)
  select p.id, new.author_id, v.client_id, 'mention', new.id, v_title, v_excerpt, v_link,
         'mention:' || new.id
    from public.profiles p
   where p.id = any(new.mentions) and p.id is distinct from new.author_id and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;

  if new.parent_id is not null then
    select author_id into v_parent_author from public.visual_comments where id = new.parent_id;
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, comment_id, title, detail, link, dedupe_key)
    select p.id, new.author_id, v.client_id, 'reply', new.id, v_title, v_excerpt, v_link,
           'reply:' || new.id
      from public.profiles p
     where p.id = v_parent_author and not (p.id = any(v_done)) and p.disabled_at is null
    on conflict (recipient_id, dedupe_key) do nothing;
  else
    insert into public.notifications
      (recipient_id, actor_id, client_id, type, comment_id, title, detail, link, dedupe_key)
    select p.id, new.author_id, v.client_id, 'comment', new.id, v_title, v_excerpt, v_link,
           'comment:' || new.id
      from public.profiles p
     where p.disabled_at is null
       and not (p.id = any(v_done))
       and (p.id = v.created_by
            or p.id in (select r.reviewer_id from public.visual_reviews r
                         where r.visual_id = v.id and r.done_at is null)
            or p.id in (select r.requested_by from public.visual_reviews r
                         where r.visual_id = v.id and r.done_at is null))
    on conflict (recipient_id, dedupe_key) do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function public.visual_comments_notify() from public, anon, authenticated;
create trigger visual_comments_notify
  after insert on public.visual_comments
  for each row execute function public.visual_comments_notify();
