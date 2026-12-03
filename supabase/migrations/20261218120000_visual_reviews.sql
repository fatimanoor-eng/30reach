-- Studio S3 + S4 (3 Dec 2026, Figma 19b checks, 19j send for review, 19k approved, M28c).
--
-- visual_reviews    who was asked to approve / have a look at a Studio post, like card_reviews (N3).
--                   Written only through send_visual() and send_card() (a card and its attached visual go
--                   together: one notification).
-- visuals           + approved_by / approved_at / approval_note (19k: "Ryan approved it: '…'")
--                   + checks: the S3 AI checks (check-claims, { v, hash, voice, claims, checkedAt }).
--                   status (draft · in_review · approved · posted) changes only through the functions below
--                   and the triggers: the app can't set it directly.
-- send_visual()     ask people; status → in_review; a card_sent notification (the "sent to you" setting)
--                   that opens the post in Studio.
-- approve_visual()  status → approved with who, when and an optional note; closes the requests. Sent with
--                   its card (open card requests): the card is approved too.
-- mark_visual_posted()  status → posted; the attached card → Posted too.
-- Editing an approved post: status → in_review, a NEW version (never merged into the approved one), and the
-- people asked before are asked again. A posted post is locked (Make a copy to edit).
-- Cards: send_card() also sends the attached visual; approving a card approves it; Posted posts it.

-- ───────────────────────────────────────────── columns
alter table public.visuals
  add column approved_by uuid references public.profiles on delete set null,
  add column approved_at timestamptz,
  add column approval_note text check (approval_note is null or char_length(approval_note) <= 300),
  add column checks jsonb check (checks is null or (jsonb_typeof(checks) = 'object'
    and pg_column_size(checks) <= 20000));

-- check-claims writes the checks as the caller (RLS: team only).
grant update (checks) on public.visuals to authenticated;

-- ───────────────────────────────────────────── visual_reviews
create table public.visual_reviews (
  id uuid primary key default gen_random_uuid(),
  visual_id uuid not null references public.visuals on delete cascade,
  reviewer_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('approve', 'look')),
  note text check (note is null or char_length(note) <= 300),
  requested_by uuid references public.profiles on delete set null,
  requested_at timestamptz not null default now(),
  done_at timestamptz,
  unique (visual_id, reviewer_id)
);
create index visual_reviews_reviewer_idx on public.visual_reviews (reviewer_id) where done_at is null;

alter table public.visual_reviews enable row level security;
grant select on public.visual_reviews to authenticated;
grant select, insert, update, delete on public.visual_reviews to service_role;
create policy "team: read" on public.visual_reviews
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── send_visual
-- Errors: not_team (42501) · bad_input (22023) · visual_not_found (P0002) · visual_posted (P0001) ·
-- no_people (22023). Returns how many were asked.
create function public.send_visual(p_visual uuid, p_people uuid[], p_kind text, p_note text default null)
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
  select id, client_id, title, status into v from public.visuals where id = p_visual;
  if not found then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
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
      (recipient_id, actor_id, client_id, type, card_id, title, detail, link, dedupe_key)
    select saved.reviewer_id, v_me, v.client_id, 'card_sent', null,
           left(coalesce(nullif(v.title, ''), 'A Studio post'), 200), p_kind, '/studio/' || v.id,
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
     set status = 'in_review', approved_by = null, approved_at = null, approval_note = null
   where id = v.id;
  return v_count;
end;
$$;
revoke execute on function public.send_visual(uuid, uuid[], text, text) from public, anon;
grant execute on function public.send_visual(uuid, uuid[], text, text) to authenticated;

-- ───────────────────────────────────────────── approve_visual
-- Anyone on the team may approve (as on cards); the reviewer row shows who was asked.
create function public.approve_visual(p_visual uuid, p_note text default null)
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
  update public.visuals
     set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_note = v_note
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
revoke execute on function public.approve_visual(uuid, text) from public, anon;
grant execute on function public.approve_visual(uuid, text) to authenticated;

-- ───────────────────────────────────────────── mark_visual_posted
create function public.mark_visual_posted(p_visual uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  select id, card_id into v from public.visuals where id = p_visual;
  if not found then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  update public.visuals set status = 'posted' where id = v.id;
  update public.visual_reviews set done_at = now() where visual_id = v.id and done_at is null;
  if v.card_id is not null then
    update public.calendar_cards set status = 'posted' where id = v.card_id and status <> 'posted';
  end if;
end;
$$;
revoke execute on function public.mark_visual_posted(uuid) from public, anon;
grant execute on function public.mark_visual_posted(uuid) to authenticated;

-- ───────────────────────────────────────────── editing after approval / posting
-- BEFORE UPDATE: a posted post is locked (words and design); an approved one goes back to review.
create function public.visuals_review_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.spec is not distinct from old.spec and new.title is not distinct from old.title then
    return new;
  end if;
  if old.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
  end if;
  if old.status = 'approved' then
    new.status := 'in_review';
    new.approved_by := null;
    new.approved_at := null;
    new.approval_note := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.visuals_review_state() from public, anon, authenticated;
create trigger visuals_review_state
  before update on public.visuals
  for each row execute function public.visuals_review_state();

-- AFTER UPDATE: back in review after an edit → the people asked before are asked again (and told).
create function public.visuals_review_again()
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
    returning id, reviewer_id, kind
  )
  insert into public.notifications
    (recipient_id, actor_id, client_id, type, card_id, title, detail, link, dedupe_key)
  select again.reviewer_id, auth.uid(), new.client_id, 'card_sent', null,
         left(coalesce(nullif(new.title, ''), 'A Studio post'), 200), again.kind, '/studio/' || new.id,
         'visual_sent:' || again.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
    from again
    join public.profiles p on p.id = again.reviewer_id and p.disabled_at is null
  on conflict (recipient_id, dedupe_key) do nothing;
  return null;
end;
$$;
revoke execute on function public.visuals_review_again() from public, anon, authenticated;
create trigger visuals_review_again
  after update on public.visuals
  for each row execute function public.visuals_review_again();

-- History (19i): the first edit after approval is its own version, never merged into the approved one.
create or replace function public.visuals_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := coalesce(new.change_reason, 'edit');
  v_last public.visual_versions;
  v_was_approved boolean := false;
begin
  if tg_op = 'UPDATE' then
    if new.spec is not distinct from old.spec and v_reason <> 'attach' then
      return null;
    end if;
    v_was_approved := old.status = 'approved';
  end if;
  select * into v_last from public.visual_versions
   where visual_id = new.id order by id desc limit 1;
  if v_reason = 'edit' and not v_was_approved and v_last.id is not null and v_last.reason = 'edit'
     and v_last.actor_id is not distinct from auth.uid()
     and v_last.updated_at > now() - interval '5 minutes' then
    update public.visual_versions
       set spec = new.spec, note = coalesce(new.change_note, v_last.note), updated_at = now()
     where id = v_last.id;
  else
    insert into public.visual_versions (visual_id, spec, reason, note, actor_id)
    values (new.id, new.spec, v_reason, new.change_note, auth.uid());
    delete from public.visual_versions x
     where x.visual_id = new.id
       and x.id not in (select id from public.visual_versions
                         where visual_id = new.id order by id desc limit 50);
  end if;
  return null;
end;
$$;

-- ───────────────────────────────────────────── cards and their visual go together
-- send_card(): the attached visual is sent too (its reviewers = the card's; one notification, the card's).
create function public.card_reviews_send_visual()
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
     set status = 'in_review', approved_by = null, approved_at = null, approval_note = null
   where id = v.id and status <> 'in_review';
  return null;
end;
$$;
revoke execute on function public.card_reviews_send_visual() from public, anon, authenticated;
create trigger card_reviews_send_visual
  after insert or update of requested_at on public.card_reviews
  for each row when (new.done_at is null)
  execute function public.card_reviews_send_visual();

-- Approving a card approves its visual; marking it Posted posts it (and closes both sets of requests).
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
       set status = 'approved', approved_by = auth.uid(), approved_at = now()
     where card_id = new.id and status in ('draft', 'in_review');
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
