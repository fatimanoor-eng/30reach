-- Review v2, Round C (15 Dec 2026; docs/REVIEW_V2_PLAN.md Round C, Figma 24b / 24c / 24d / 23f): review rounds,
-- box notes, Send to client.
--
-- review_rounds     one row per round of a link: Round 1 internal, then a client round each time the team sends.
-- review_links      + current_round_id (the round the link is in now). A new link starts in Round 1, internal.
-- review_posts      + sent_at: when the post first went to the client. The client sees a post only once it's set
--                   (and while it's "in review"). A post added mid-round is "Not sent yet" until "Send update".
--                   Moving a post to another link clears it (the new link's client hasn't had it).
--                   status stays: "Save draft" keeps a post out of every send (a deviation from the plan, which
--                   dropped it; nothing else needs it gone).
-- review_comments   + round_id (set by a trigger: the link's current round; a reply takes its parent's), view,
--                   box_w / box_h (a box: pin_x / pin_y is its top-left corner), anchor, parent_id (replies, one
--                   level), hidden_from_client (team only), resolved_by. Notes on a draft in no link have no round
--                   (internal by definition).
-- send_review_round(link, message)  starts the next client round and sends the link's posts that are in review.
-- send_review_update(link)          sends the posts added since, in the same client round.
-- What the client may see is decided in review-public (logic.ts: clientNotes), never in the browser.

-- ───────────────────────────────────────────── review_rounds
create table public.review_rounds (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.review_links on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  number int not null,
  kind text not null,
  message text,
  started_by uuid references public.profiles on delete set null default auth.uid(),
  started_at timestamptz not null default now(),
  constraint review_rounds_link_number_key unique (link_id, number),
  constraint review_rounds_number_check check (number >= 1),
  constraint review_rounds_kind_check check (kind in ('internal', 'client')),
  constraint review_rounds_message_check check (message is null or char_length(message) between 1 and 1000)
);
create index review_rounds_client on public.review_rounds (client_id);

alter table public.review_rounds enable row level security;
-- Read only for the team: rounds are made by the trigger and the two functions below (security definer).
grant select on public.review_rounds to authenticated;
grant select, insert, update, delete on public.review_rounds to service_role;
create policy "team: read review rounds" on public.review_rounds
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── review_links.current_round_id, review_posts.sent_at
alter table public.review_links add column current_round_id uuid;
alter table public.review_links
  add constraint review_links_current_round_fkey
  foreign key (current_round_id) references public.review_rounds on delete set null;

alter table public.review_posts add column sent_at timestamptz;

-- ───────────────────────────────────────────── review_comments: notes
alter table public.review_comments
  add column round_id uuid,
  add column view text,
  add column box_w numeric(5, 2),
  add column box_h numeric(5, 2),
  add column anchor text not null default 'media',
  add column parent_id uuid,
  add column hidden_from_client boolean not null default false,
  add column resolved_by uuid;
-- Named checks and keys in their own statements (inline ones would be auto-named).
alter table public.review_comments
  -- set null, not cascade: deleting a link keeps its posts (review_link_id set null), and so their notes.
  add constraint review_comments_round_fkey
    foreign key (round_id) references public.review_rounds on delete set null,
  add constraint review_comments_parent_fkey
    foreign key (parent_id) references public.review_comments on delete cascade,
  add constraint review_comments_resolved_by_fkey
    foreign key (resolved_by) references public.profiles on delete set null,
  add constraint review_comments_note_view_check
    check (view is null or view in ('feed', 'profile', 'opened', 'full', 'post', 'page_desktop', 'page_phone')),
  add constraint review_comments_anchor_check check (anchor in ('media', 'screen')),
  -- A box: both sides or neither, on a pin (its top-left corner), at least 1 % each way, inside the media.
  add constraint review_comments_box_check check (
    (box_w is null) = (box_h is null)
    and (
      box_w is null
      or (pin_x is not null and box_w between 1 and 100 and box_h between 1 and 100
          and pin_x + box_w <= 100.01 and pin_y + box_h <= 100.01)
    )
  ),
  add constraint review_comments_parent_check check (parent_id is null or parent_id <> id);
create index review_comments_round on public.review_comments (round_id);
create index review_comments_parent on public.review_comments (parent_id);

-- The team: notes with a view / box / anchor, replies; hides and resolves. round_id is set by the trigger.
grant insert (view, box_w, box_h, anchor, parent_id, hidden_from_client),
  update (hidden_from_client, resolved_by)
  on public.review_comments to authenticated;

-- ───────────────────────────────────────────── existing data
-- Every link gets Round 1 (internal). A link whose posts the client can see today ("in review") also gets Round 2
-- (client), so shared links keep working: those posts count as sent, and their notes belong to Round 2.
insert into public.review_rounds (link_id, client_id, number, kind, started_by, started_at)
select l.id, l.client_id, 1, 'internal', null, l.created_at from public.review_links l;

insert into public.review_rounds (link_id, client_id, number, kind, started_by, started_at)
select l.id, l.client_id, 2, 'client', null, now()
  from public.review_links l
 where exists (select 1 from public.review_posts p where p.review_link_id = l.id and p.status = 'in_review');

update public.review_links l
   set current_round_id = (select r.id from public.review_rounds r where r.link_id = l.id
                            order by r.number desc limit 1);

update public.review_posts p
   set sent_at = r.started_at
  from public.review_links l
  join public.review_rounds r on r.id = l.current_round_id and r.kind = 'client'
 where p.review_link_id = l.id and p.status = 'in_review';

update public.review_comments c
   set round_id = l.current_round_id
  from public.review_posts p
  join public.review_links l on l.id = p.review_link_id
 where p.id = c.post_id;

do $$
begin
  if exists (select 1 from public.review_links where current_round_id is null) then
    raise exception 'review_rounds: a link has no current round';
  end if;
  if exists (select 1 from public.review_comments c join public.review_posts p on p.id = c.post_id
              where p.review_link_id is not null and c.round_id is null) then
    raise exception 'review_rounds: a note on a link has no round';
  end if;
end;
$$;

-- ───────────────────────────────────────────── a new link starts in Round 1
-- security definer: the team may not write rounds or current_round_id.
create or replace function public.review_links_start_round()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round uuid;
begin
  insert into public.review_rounds (link_id, client_id, number, kind, started_by, started_at)
  values (new.id, new.client_id, 1, 'internal', auth.uid(), new.created_at)
  returning id into v_round;
  update public.review_links set current_round_id = v_round where id = new.id;
  return null;
end;
$$;
revoke all on function public.review_links_start_round() from public, anon, authenticated;
create trigger review_links_start_round
  after insert on public.review_links
  for each row execute function public.review_links_start_round();

-- ───────────────────────────────────────────── a post moved to another link is not sent there yet
create or replace function public.review_posts_link_moved()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.review_link_id is distinct from old.review_link_id then
    new.sent_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.review_posts_link_moved() from public, anon, authenticated;
create trigger review_posts_link_moved
  before update of review_link_id on public.review_posts
  for each row execute function public.review_posts_link_moved();

-- Its notes go with it into the new link's Round 1 (internal: that link's client hasn't seen them), or into no
-- round if it leaves every link. security definer: the team may not write round_id.
create or replace function public.review_posts_move_notes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.review_comments c
     set round_id = (select r.id from public.review_rounds r
                      where r.link_id = new.review_link_id and r.number = 1)
   where c.post_id = new.id;
  return null;
end;
$$;
revoke all on function public.review_posts_move_notes() from public, anon, authenticated;
create trigger review_posts_move_notes
  after update of review_link_id on public.review_posts
  for each row when (new.review_link_id is distinct from old.review_link_id)
  execute function public.review_posts_move_notes();

-- ───────────────────────────────────────────── a note's round, and a reply's place
-- A note belongs to its link's current round (nobody picks it). A reply takes its parent's round, platform and
-- view, on the same post, one level deep. Runs after review_comments_fill_client (trigger names sort that way).
create or replace function public.review_comments_fill_round()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent record;
begin
  if new.parent_id is not null then
    select c.post_id, c.parent_id, c.round_id, c.platform, c.view into v_parent
      from public.review_comments c where c.id = new.parent_id;
    if not found or v_parent.post_id <> new.post_id or v_parent.parent_id is not null then
      raise exception 'bad_parent' using errcode = '23514';
    end if;
    new.round_id := v_parent.round_id;
    new.platform := v_parent.platform;
    new.view := v_parent.view;
  else
    select l.current_round_id into new.round_id
      from public.review_posts p join public.review_links l on l.id = p.review_link_id
     where p.id = new.post_id;
  end if;
  return new;
end;
$$;
revoke all on function public.review_comments_fill_round() from public, anon, authenticated;
create trigger review_comments_fill_round
  before insert on public.review_comments
  for each row execute function public.review_comments_fill_round();

-- ───────────────────────────────────────────── Send to client (24d), Send update
/**
 * Starts the link's next round, with the client, and sends its posts that are in review and not sent yet.
 * Also "Send again" after the client asked for changes (Round 3, 4 …). Team only; an ended link can't be sent.
 * Returns the new round's number and how many posts were sent now.
 */
create or replace function public.send_review_round(p_link uuid, p_message text)
returns table (round_number int, posts_sent int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link record;
  v_number int;
  v_round uuid;
  v_sent int;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  select l.id, l.client_id, l.revoked_at, l.expires_at into v_link
    from public.review_links l where l.id = p_link for update;
  if not found then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
  if v_link.revoked_at is not null or v_link.expires_at <= now() then
    raise exception 'link_ended' using errcode = '22023';
  end if;
  select coalesce(max(r.number), 0) + 1 into v_number from public.review_rounds r where r.link_id = p_link;
  insert into public.review_rounds (link_id, client_id, number, kind, message, started_by)
  values (p_link, v_link.client_id, v_number, 'client', nullif(btrim(coalesce(p_message, '')), ''), auth.uid())
  returning id into v_round;
  update public.review_links set current_round_id = v_round where id = p_link;
  update public.review_posts set sent_at = now()
   where review_link_id = p_link and status = 'in_review' and sent_at is null;
  get diagnostics v_sent = row_count;
  return query select v_number, v_sent;
end;
$$;
revoke all on function public.send_review_round(uuid, text) from public, anon;
grant execute on function public.send_review_round(uuid, text) to authenticated;

/** Sends the posts added since the round started ("Not sent yet"), in the same client round. Returns how many. */
create or replace function public.send_review_update(p_link uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_sent int;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  select r.kind into v_kind
    from public.review_links l join public.review_rounds r on r.id = l.current_round_id
   where l.id = p_link and l.revoked_at is null and l.expires_at > now();
  if v_kind is distinct from 'client' then
    raise exception 'not_with_client' using errcode = '22023';
  end if;
  update public.review_posts set sent_at = now()
   where review_link_id = p_link and status = 'in_review' and sent_at is null;
  get diagnostics v_sent = row_count;
  return v_sent;
end;
$$;
revoke all on function public.send_review_update(uuid) from public, anon;
grant execute on function public.send_review_update(uuid) to authenticated;
