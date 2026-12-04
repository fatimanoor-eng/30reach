-- Studio posts: Delete and Archive (4 Dec 2026). See docs/STATUS.md › Post delete / archive.
--
-- delete_visual()   only the post's author (created_by). Not a posted post (the record of what went out).
--                   In review or approved: the review is cancelled and everyone asked (and whoever approved)
--                   is told ("deleted the Studio post …", type card_sent, detail 'withdrawn').
--                   Direct deletes from the app are closed: this function is the only way.
-- archive_visual()  posted posts only, anyone on the team: archived_at hides it from the lists (the Posts view
--                   has an "Archived" filter); unarchive puts it back.

alter table public.visuals
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles on delete set null;

revoke delete on public.visuals from authenticated;

-- Errors: not_team (42501) · visual_not_found (P0002) · not_author (42501) · visual_posted (P0001).
-- Returns how many people were told the review was cancelled.
create function public.delete_visual(p_visual uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_me uuid := auth.uid();
  v_told integer := 0;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  select id, client_id, title, status, created_by, shared, approved_by into v
    from public.visuals where id = p_visual;
  if not found or (not v.shared and v.created_by is distinct from v_me) then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.created_by is distinct from v_me then
    raise exception 'not_author' using errcode = '42501';
  end if;
  if v.status = 'posted' then
    raise exception 'visual_posted' using errcode = 'P0001';
  end if;

  if v.status in ('in_review', 'approved') then
    with people as (
      select r.reviewer_id as id from public.visual_reviews r
       where r.visual_id = v.id and (r.done_at is null or v.status = 'approved')
      union
      select v.approved_by where v.approved_by is not null
    ), told as (
      insert into public.notifications
        (recipient_id, actor_id, client_id, type, card_id, title, detail, link, dedupe_key)
      select p.id, v_me, v.client_id, 'card_sent', null,
             left(coalesce(nullif(v.title, ''), 'A Studio post'), 200), 'withdrawn', '/studio/posts',
             'visual_withdrawn:' || v.id || ':' || p.id
        from people
        join public.profiles p on p.id = people.id and p.disabled_at is null
       where p.id is distinct from v_me
      on conflict (recipient_id, dedupe_key) do nothing
      returning 1
    )
    select count(*) into v_told from told;
  end if;

  delete from public.visuals where id = v.id;
  return v_told;
end;
$$;
revoke execute on function public.delete_visual(uuid) from public, anon;
grant execute on function public.delete_visual(uuid) to authenticated;

-- Errors: not_team (42501) · visual_not_found (P0002) · not_posted (P0001).
create function public.archive_visual(p_visual uuid, p_archived boolean default true)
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
  select id, status, created_by, shared into v from public.visuals where id = p_visual;
  if not found or (not v.shared and v.created_by is distinct from auth.uid()) then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if v.status <> 'posted' then
    raise exception 'not_posted' using errcode = 'P0001';
  end if;
  update public.visuals
     set archived_at = case when p_archived then now() else null end,
         archived_by = case when p_archived then auth.uid() else null end
   where id = v.id;
end;
$$;
revoke execute on function public.archive_visual(uuid, boolean) from public, anon;
grant execute on function public.archive_visual(uuid, boolean) to authenticated;
