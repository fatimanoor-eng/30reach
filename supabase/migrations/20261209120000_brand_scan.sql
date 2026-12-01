-- Brand B2 (1 Dec 2026, Figma 18b, 18d, 18g, 19e): "Find the brand". scan-site (mode brand) reads the client's
-- website (logo, colours, fonts: 1 credit), writes the voice and pillars with Groq (free), and copies
-- Instagram photos (2 credits). The browser drives it one step at a time (18b's live checklist).
--
-- brands.scan while scanning and after:
--   {by, started_at, finished_at?, sources: {website, instagram}, steps: {site|voice|photos: done|failed|skipped},
--    found: {logos, colours, fonts[], pillars, photos}, credits, problems: [{part, reason, ...}], text?}
--   `text` (the page, for the voice step) is removed when the scan finishes.
-- The scan writes palette / fonts / voice / pillars straight into the brand with nothing confirmed
-- (status to_check): the team confirms or fixes each part on the Brand page (18d).
--
-- claim_brand_scan()  starts a scan atomically (service role only): a brand that isn't set up, or a scan
--                     that stopped part way (yours, or anyone's after 10 minutes).
-- brands_history      skips the scan's own writes (status scanning); scan-site logs one "scan" event at the end.

create function public.claim_brand_scan(p_client uuid, p_actor uuid, p_sources jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan jsonb;
begin
  insert into public.brands (client_id, updated_by)
  values (p_client, p_actor)
  on conflict (client_id) do nothing;

  update public.brands b set
    status = 'scanning',
    scan = jsonb_build_object(
      'by', p_actor,
      'started_at', now(),
      'sources', coalesce(p_sources, '{}'::jsonb),
      'steps', '{}'::jsonb,
      'found', '{}'::jsonb,
      'credits', 0,
      'problems', '[]'::jsonb),
    updated_at = now(),
    updated_by = p_actor
  where b.client_id = p_client
    and (b.status = 'none'
         or (b.status = 'scanning'
             and ((b.scan ->> 'by') = p_actor::text
                  or coalesce((b.scan ->> 'started_at')::timestamptz, '-infinity') < now() - interval '10 minutes')))
  returning b.scan into v_scan;
  return v_scan; -- null: already set up, or someone else is scanning right now
end;
$$;
revoke execute on function public.claim_brand_scan(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_brand_scan(uuid, uuid, jsonb) to service_role;

-- Same as 20261208120000_brand, plus: a scan's own writes aren't history (one "scan" event is logged when
-- it finishes).
create or replace function public.brands_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parts text[] := '{}';
  v_kind text;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'scanning' or new.status = 'scanning' then
      return null;
    end if;
    if new.palette is distinct from old.palette or new.fonts is distinct from old.fonts
       or new.starter_look is distinct from old.starter_look then
      v_parts := array_append(v_parts, 'look');
    end if;
    if new.voice is distinct from old.voice then v_parts := array_append(v_parts, 'voice'); end if;
    if new.pillars is distinct from old.pillars then v_parts := array_append(v_parts, 'pillars'); end if;
    if cardinality(v_parts) > 0 then
      v_kind := case when new.starter_look is not null and new.starter_look is distinct from old.starter_look
                     then 'starter' else 'edit' end;
    elsif new.confirmed is distinct from old.confirmed then
      v_kind := 'confirm';
      select coalesce(array_agg(k), '{}') into v_parts
        from jsonb_object_keys(new.confirmed) k
       where new.confirmed -> k is distinct from old.confirmed -> k;
    else
      return null; -- status / timestamps / scan notes only
    end if;
    insert into public.brand_events (client_id, actor_id, kind, parts)
    values (new.client_id, auth.uid(), v_kind, v_parts);
    delete from public.brand_events e
     where e.client_id = new.client_id
       and e.id not in (select id from public.brand_events
                         where client_id = new.client_id order by id desc limit 200);
  end if;
  return null;
end;
$$;
revoke execute on function public.brands_history() from public, anon, authenticated;

-- The page text is kept only while scanning (the voice step reads it); it is never shown.
comment on column public.brands.scan is
  'Last scan (B2): by, started_at, finished_at, sources, steps, found, credits, problems; text only while scanning.';
