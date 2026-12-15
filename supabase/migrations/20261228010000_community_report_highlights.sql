-- Community report, part B2 (15 Dec 2026, Figma 25d section 2 "Highlights", 25e–g PDF).
--
-- community_posts   + outcome ("What happened": she replied, 23 upvotes …) and shot_path (a pasted screenshot,
--                   community-shots/{client}/posts/{post}-{stamp}.{ext}). Saved with set_community_highlight.
-- community_logs    + outcome (the team updates logs directly).
-- community_report_cleanup also returns post screenshots nothing points at any more (the post was cleaned up by
--   Find posts after 90 days, or its screenshot was replaced). A frozen report keeps its own copies under
--   {client}/reports/{report}/, so cleaning never touches a frozen report.
--
-- Errors: not_team (42501) · post_not_found (P0002) · not_commented / bad_outcome / bad_shot (22023)

alter table public.community_posts
  add column outcome text check (outcome is null or char_length(outcome) <= 300),
  add column shot_path text check (shot_path is null or char_length(shot_path) <= 200);

alter table public.community_logs
  add column outcome text check (outcome is null or char_length(outcome) <= 300);
grant update (outcome) on public.community_logs to authenticated;

create function public.set_community_highlight(p_post uuid, p_outcome text, p_shot_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_status text;
  v_outcome text := nullif(btrim(coalesce(p_outcome, '')), '');
  v_shot text := nullif(btrim(coalesce(p_shot_path, '')), '');
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if v_outcome is not null and char_length(v_outcome) > 300 then
    raise exception 'bad_outcome' using errcode = '22023';
  end if;
  select client_id, status into v_client, v_status from public.community_posts where id = p_post;
  if not found then
    raise exception 'post_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'commented' then
    raise exception 'not_commented' using errcode = '22023';
  end if;
  if v_shot is not null and (char_length(v_shot) > 200
       or v_shot not like v_client::text || '/posts/' || p_post::text || '-%') then
    raise exception 'bad_shot' using errcode = '22023';
  end if;
  update public.community_posts set outcome = v_outcome, shot_path = v_shot where id = p_post;
end;
$$;
revoke execute on function public.set_community_highlight(uuid, text, text) from public, anon;
grant execute on function public.set_community_highlight(uuid, text, text) to authenticated;

-- Same as 20261228000000, plus post screenshots.
create or replace function public.community_report_cleanup(p_client uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  delete from public.community_logs where client_id = p_client and done_on < current_date - 90;
  delete from public.community_reports
   where client_id = p_client and status = 'draft' and week_start < current_date - 35;
  return query
  select o.name from storage.objects o
   where o.bucket_id = 'community-shots'
     and o.created_at < now() - interval '1 hour' -- not one being saved right now
     and (
       (o.name like p_client::text || '/logs/%'
         and not exists (select 1 from public.community_logs l where l.shot_path = o.name))
       or (o.name like p_client::text || '/posts/%'
         and not exists (select 1 from public.community_posts p where p.shot_path = o.name))
     );
end;
$$;
