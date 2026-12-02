-- B5 fix (2 Dec 2026): "Their website": a screenshot of the client's homepage, taken by the brand scan
-- (Firecrawl's screenshot format: no extra credits) and shown under Look as a style reference for Studio.
-- Stored like a brand photo: brand_assets kind 'screenshot' in the brand-assets bucket (JPEG ≤ 300 KB),
-- one per client (a new scan replaces it).

-- kind: photo · logo · screenshot (the unnamed checks from 20261208120000_brand are found by their text).
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.brand_assets'::regclass and contype = 'c'
       and (pg_get_constraintdef(oid) ilike '%kind%photo%logo%'
            or pg_get_constraintdef(oid) ilike '%kind%=%photo%bucket%=%brand-assets%')
  loop
    execute format('alter table public.brand_assets drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.brand_assets
  add constraint brand_assets_kind_check check (kind in ('photo', 'logo', 'screenshot')),
  add constraint brand_assets_kind_bucket_check
    check ((kind in ('photo', 'screenshot')) = (bucket = 'brand-assets'));

-- At most 24 photos, 3 logos and 1 screenshot per client.
create or replace function public.brand_assets_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.brand_assets
       where client_id = new.client_id and kind = new.kind)
     >= (case new.kind when 'photo' then 24 when 'logo' then 3 else 1 end) then
    raise exception 'too_many_%', new.kind || 's' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.brand_assets_limit() from public, anon, authenticated;
