-- Brand B3 (1 Dec 2026, Figma 18h): Scan again, "what changed", and the brand history.
--
-- Scan again reads the site (and Instagram) like the first scan, but nothing is overwritten: the results go
-- into brands.pending as a list of changes (logo, each colour, fonts, voice, pillars, new photos). The team
-- picks Keep or Use new for each (18h); scan-site applies the chosen ones and writes one history event.
-- Posts already made keep their old look (they store their own spec, S2).
--
-- brands.pending   {by, started_at, finished_at?, sources, steps, credits, changes: [...], problems, text?}
--                  new files (a logo, photos) wait in storage under {client}/pending-… until applied or kept.
-- brand_assets.hash  sha-256 of the stored file: tells "new photos" from ones already saved. Older rows are
--                    filled in by the next Scan again.
-- brand_events.detail  what a scan / an apply did, for the history ("applied the logo and accent colour").
-- claim_brand_rescan()  starts Scan again atomically (service role only).

alter table public.brand_assets
  add column hash text check (hash is null or hash ~ '^[0-9a-f]{64}$');
create index brand_assets_hash_idx on public.brand_assets (client_id, hash);

alter table public.brand_events
  add column detail jsonb check (detail is null or jsonb_typeof(detail) = 'object');

-- Scan again: a set-up brand, with no other re-scan running (yours, or anyone's after 10 minutes) and no
-- changes waiting to be reviewed. Returns the new pending notes; null when it can't start (the function
-- then says why: busy or changes waiting).
create function public.claim_brand_rescan(p_client uuid, p_actor uuid, p_sources jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending jsonb;
begin
  update public.brands b set
    pending = jsonb_build_object(
      'by', p_actor,
      'started_at', now(),
      'sources', coalesce(p_sources, '{}'::jsonb),
      'steps', '{}'::jsonb,
      'credits', 0,
      'changes', '[]'::jsonb,
      'problems', '[]'::jsonb)
  where b.client_id = p_client
    and b.status in ('to_check', 'ready')
    and (b.pending is null
         or (b.pending ->> 'finished_at' is null
             and ((b.pending ->> 'by') = p_actor::text
                  or coalesce((b.pending ->> 'started_at')::timestamptz, '-infinity')
                     < now() - interval '10 minutes')))
  returning b.pending into v_pending;
  return v_pending;
end;
$$;
revoke execute on function public.claim_brand_rescan(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_brand_rescan(uuid, uuid, jsonb) to service_role;

-- Same as 20261209120000_brand_scan, plus: applying a re-scan's changes (pending → null) isn't logged here;
-- scan-site logs one apply_changes event that says what was used and what was kept.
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
    if old.pending is not null and new.pending is null then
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
      return null; -- status / timestamps / scan notes / pending only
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

-- Events written by scan-site (scan, apply_changes) keep the same 200 cap.
create function public.brand_events_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.brand_events e
   where e.client_id = new.client_id
     and e.id not in (select id from public.brand_events
                       where client_id = new.client_id order by id desc limit 200);
  return null;
end;
$$;
revoke execute on function public.brand_events_cap() from public, anon, authenticated;
create trigger brand_events_cap
  after insert on public.brand_events
  for each row when (new.kind in ('scan', 'apply_changes'))
  execute function public.brand_events_cap();

comment on column public.brands.pending is
  'Scan again (B3): changes waiting for Keep / Use new (18h): by, started_at, finished_at, sources, steps, credits, changes, problems.';
