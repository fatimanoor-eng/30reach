-- Studio S6 (4 Dec 2026, Figma 19l "versions for other platforms"): one post, re-flowed for each size.
--
-- make_versions(p_visual, p_versions)  makes the picked versions in one go (all or nothing):
--   p_versions   [{ platform, format, card_format, spec }]  (≤ 6; spec re-flowed in the browser by the same
--                renderer the post maker uses: the database never draws)
--   each one     a new draft post, parent_id = the original (a version of a version links to the first
--                original), the same title, idea, privacy (shared) and client. Its own review: send, approve,
--                post on its own (S4 rules unchanged).
--   card         when the original is on a calendar card, the version gets its own card on the same day
--                (the version's platform and format, the original card's title, hook and caption), attached.
--   returns      the new posts' ids, in the order given.
-- "Update versions from the original" needs nothing new: the app saves the re-flowed spec on each version as an
-- ordinary edit (history keeps the old one; an approved version goes back to review as with any edit).
--
-- Errors: not_team (42501) · visual_not_found (P0002) · bad_versions (22023)

create index if not exists visuals_parent_idx on public.visuals (parent_id) where parent_id is not null;

create function public.make_versions(p_visual uuid, p_versions jsonb)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_date date;
  v_title text;
  v_hook text;
  v_caption text;
  x jsonb;
  v_root uuid;
  v_card uuid;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_platform text;
  v_format text;
  v_card_format text;
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  select id, client_id, parent_id, title, idea_id, card_id, shared, created_by into v
    from public.visuals where id = p_visual;
  if not found or (not v.shared and v.created_by is distinct from auth.uid()) then
    raise exception 'visual_not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_versions) is distinct from 'array'
     or jsonb_array_length(p_versions) not between 1 and 6 then
    raise exception 'bad_versions' using errcode = '22023';
  end if;

  v_root := coalesce(v.parent_id, v.id);
  if v.card_id is not null then
    select date, title, hook, caption into v_date, v_title, v_hook, v_caption
      from public.calendar_cards where id = v.card_id;
  end if;

  for x in select * from jsonb_array_elements(p_versions) loop
    v_platform := x ->> 'platform';
    v_format := x ->> 'format';
    v_card_format := x ->> 'card_format';
    if v_platform not in ('instagram', 'tiktok', 'linkedin', 'facebook', 'x')
       or v_format not in ('post', 'carousel', 'story', 'document', 'cover')
       or jsonb_typeof(x -> 'spec') is distinct from 'object'
       or v_card_format is null or char_length(v_card_format) > 20 then
      raise exception 'bad_versions' using errcode = '22023';
    end if;

    v_card := null;
    if v_date is not null then
      insert into public.calendar_cards (client_id, date, platform, format, title, hook, caption, status)
      values (v.client_id, v_date, v_platform, v_card_format, v_title, v_hook, v_caption, 'drafting')
      returning id into v_card;
    end if;

    -- The table's own checks (spec shape and size, slides 1–10) still apply.
    insert into public.visuals
      (client_id, parent_id, card_id, attached_at, idea_id, title, platform, format, spec, shared,
       change_reason, change_note)
    values
      (v.client_id, v_root, v_card, case when v_card is null then null else now() end, v.idea_id, v.title,
       v_platform, v_format, x -> 'spec', v.shared, 'create',
       case v_platform when 'instagram' then case v_format when 'story' then 'made a Story version'
                                                                else 'made an Instagram version' end
                       when 'tiktok' then 'made a TikTok version' when 'linkedin' then 'made a LinkedIn version'
                       when 'facebook' then 'made a Facebook version' else 'made an X version' end)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$$;
revoke execute on function public.make_versions(uuid, jsonb) from public, anon;
grant execute on function public.make_versions(uuid, jsonb) to authenticated;
