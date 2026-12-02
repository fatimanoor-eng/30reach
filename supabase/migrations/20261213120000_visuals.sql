-- Studio S2 (2 Dec 2026, Figma 19a, 19b, 19d, 19i, 09 ×2, 19h, M27, M28a–c): the post maker.
--
-- visuals          one post's design. `spec` is the whole visual as JSON (size, style, slides with their text,
--                  layout, photo and alt text, and a snapshot of the brand it was made with, so posts already
--                  made keep their look when the brand changes). Never a picture: screens and exports draw it.
--   origin_card_id   the calendar card it was made from (19d "A calendar card"), if any
--   card_id          the card it's ATTACHED to (Attach to card, 09 "visual attached", the calendar thumbnail).
--                    One visual per card; deleting the card keeps the visual (it stays in "Made this month").
--   idea_id          the idea it was made from (19d "An idea"), if any
--   parent_id        a version made for another platform (S6)
--   status           draft · in_review · approved · posted (review in S4)
--   change_reason / change_note   what the last save was ("edit", "changed the style to Dark"): the history
--                    trigger turns them into a version.
-- visual_versions  the history (19i): every option pick, edit (merged per person within 5 minutes), restore.
--                  Last 50 per visual. Restore = the old spec saved again as a new version (nothing is lost).

create table public.visuals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  origin_card_id uuid references public.calendar_cards on delete set null,
  card_id uuid unique references public.calendar_cards on delete set null,
  idea_id uuid references public.ideas on delete set null,
  parent_id uuid references public.visuals on delete set null,
  title text not null default '' check (char_length(title) <= 120),
  platform text check (platform in ('instagram', 'tiktok', 'linkedin', 'facebook', 'x', 'youtube')),
  format text not null default 'post'
    check (format in ('post', 'carousel', 'story', 'document', 'cover')),
  spec jsonb not null check (jsonb_typeof(spec) = 'object' and jsonb_typeof(spec -> 'slides') = 'array'
    and jsonb_array_length(spec -> 'slides') between 1 and 10),
  why jsonb,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'posted')),
  change_reason text check (change_reason in ('create', 'option', 'edit', 'restore', 'attach')),
  change_note text check (change_note is null or char_length(change_note) <= 120),
  attached_at timestamptz,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  updated_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- attached only to a card of the same client (checked by trigger below)
  check (pg_column_size(spec) <= 200000)
);
create index visuals_client_idx on public.visuals (client_id, created_at desc);
create index visuals_origin_card_idx on public.visuals (origin_card_id);

alter table public.visuals enable row level security;
grant select, delete on public.visuals to authenticated;
grant insert (client_id, origin_card_id, card_id, idea_id, parent_id, title, platform, format, spec, why,
              change_reason, change_note)
  on public.visuals to authenticated;
grant update (card_id, title, platform, format, spec, change_reason, change_note, attached_at)
  on public.visuals to authenticated;
grant select, insert, update, delete on public.visuals to service_role;
create policy "team: visuals" on public.visuals
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- Who changed it and when; a card from another client can't be attached.
create function public.visuals_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Checked only when a link is set or changed (deleting a card clears both links, one after the other).
  if new.card_id is not null and (tg_op = 'INSERT' or new.card_id is distinct from old.card_id) and not exists (
    select 1 from public.calendar_cards c where c.id = new.card_id and c.client_id = new.client_id
  ) then
    raise exception 'card_not_found' using errcode = 'P0001';
  end if;
  if new.origin_card_id is not null
     and (tg_op = 'INSERT' or new.origin_card_id is distinct from old.origin_card_id) and not exists (
    select 1 from public.calendar_cards c where c.id = new.origin_card_id and c.client_id = new.client_id
  ) then
    raise exception 'card_not_found' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    if new.card_id is distinct from old.card_id and new.card_id is not null then
      new.attached_at := now();
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.visuals_touch() from public, anon, authenticated;
create trigger visuals_touch
  before insert or update on public.visuals
  for each row execute function public.visuals_touch();

-- ───────────────────────────────────────────── versions (19i)
create table public.visual_versions (
  id bigint generated always as identity primary key,
  visual_id uuid not null references public.visuals on delete cascade,
  spec jsonb not null,
  reason text not null check (reason in ('create', 'option', 'edit', 'restore', 'attach')),
  note text check (note is null or char_length(note) <= 120),
  actor_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index visual_versions_visual_idx on public.visual_versions (visual_id, id desc);

alter table public.visual_versions enable row level security;
grant select on public.visual_versions to authenticated;
grant select, insert, update, delete on public.visual_versions to service_role;
create policy "team: read visual versions" on public.visual_versions
  for select to authenticated using ((select public.is_team()));

-- Every saved spec becomes a version. Edits by the same person within 5 minutes merge into their last
-- edit version (auto-save while typing isn't 40 versions). Last 50 kept.
create function public.visuals_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := coalesce(new.change_reason, 'edit');
  v_last public.visual_versions;
begin
  if tg_op = 'UPDATE' and new.spec is not distinct from old.spec and v_reason <> 'attach' then
    return null;
  end if;
  select * into v_last from public.visual_versions
   where visual_id = new.id order by id desc limit 1;
  if v_reason = 'edit' and v_last.id is not null and v_last.reason = 'edit'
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
revoke execute on function public.visuals_history() from public, anon, authenticated;
create trigger visuals_history
  after insert or update on public.visuals
  for each row execute function public.visuals_history();
