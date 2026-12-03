-- Studio privacy and smart starts, from the live review test (3 Dec 2026). Batch B.
-- See docs/STATUS.md › Private chats.
--
-- studio_chats      private: only the person who started a chat sees it (and its messages). Rename / delete
--                   stay as before (title; delete), now only on your own chats.
--                   + idea_id / moment_key: what a smart start made it from, so the post made in it is linked.
-- visuals           + shared: a post made in a chat starts private (shared = false: only its maker sees it);
--                   it's shared with the team once attached to a card or sent for review, and stays shared.
--                   Posts made any other way are shared from the start (the default).
--                   + moment_key: the dated moment it's for ("2026-12-25:Christmas"), so that smart start hides.
--                   visual_versions / visual_reviews follow their post: a private post's history is private too.

-- ───────────────────────────────────────────── chats: private
alter table public.studio_chats
  add column idea_id uuid references public.ideas on delete set null,
  add column moment_key text check (moment_key is null or char_length(moment_key) <= 80);
grant update (idea_id, moment_key) on public.studio_chats to authenticated;

drop policy "team: studio chats" on public.studio_chats;
create policy "own: studio chats" on public.studio_chats
  for all to authenticated
  using ((select public.is_team()) and created_by = (select auth.uid()))
  with check ((select public.is_team()) and created_by = (select auth.uid()));

drop policy "team: read studio messages" on public.studio_messages;
create policy "own: read studio messages" on public.studio_messages
  for select to authenticated
  using ((select public.is_team())
         and exists (select 1 from public.studio_chats c
                      where c.id = chat_id and c.created_by = (select auth.uid())));

-- The open post and the idea must belong to the chat's client.
create or replace function public.studio_chats_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.visual_id is not null and (tg_op = 'INSERT' or new.visual_id is distinct from old.visual_id)
     and not exists (select 1 from public.visuals v where v.id = new.visual_id and v.client_id = new.client_id)
  then
    raise exception 'visual_not_found' using errcode = 'P0001';
  end if;
  if new.idea_id is not null and (tg_op = 'INSERT' or new.idea_id is distinct from old.idea_id)
     and not exists (select 1 from public.ideas i where i.id = new.idea_id and i.client_id = new.client_id)
  then
    raise exception 'idea_not_found' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- ───────────────────────────────────────────── visuals: private until shared
alter table public.visuals
  add column shared boolean not null default true,
  add column moment_key text check (moment_key is null or char_length(moment_key) <= 80);
grant insert (shared, moment_key) on public.visuals to authenticated;

drop policy "team: visuals" on public.visuals;
create policy "team: visuals, yours or shared" on public.visuals
  for all to authenticated
  using ((select public.is_team()) and (shared or created_by = (select auth.uid())))
  with check ((select public.is_team()) and (shared or created_by = (select auth.uid())));

-- Attached to a card → shared (and never private again).
create function public.visuals_share()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.shared then
    new.shared := true;
  end if;
  if new.card_id is not null then
    new.shared := true;
  end if;
  return new;
end;
$$;
revoke execute on function public.visuals_share() from public, anon, authenticated;
create trigger visuals_share
  before insert or update on public.visuals
  for each row execute function public.visuals_share();

-- Sent for review (send_visual, or with its card) → shared.
create function public.visual_reviews_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.visuals set shared = true where id = new.visual_id and not shared;
  return null;
end;
$$;
revoke execute on function public.visual_reviews_share() from public, anon, authenticated;
create trigger visual_reviews_share
  after insert or update on public.visual_reviews
  for each row execute function public.visual_reviews_share();

-- A post's history and review rows follow the post (visuals RLS inside the subquery).
drop policy "team: read visual versions" on public.visual_versions;
create policy "team: read visual versions" on public.visual_versions
  for select to authenticated
  using ((select public.is_team()) and exists (select 1 from public.visuals v where v.id = visual_id));

drop policy "team: read" on public.visual_reviews;
create policy "team: read" on public.visual_reviews
  for select to authenticated
  using ((select public.is_team()) and exists (select 1 from public.visuals v where v.id = visual_id));
