-- Brand page edge cases (Figma 18j, 4 Dec 2026): "Upload their font" when their font isn't free.
--
-- brand_assets   + kind 'font' (brand-assets bucket, ≤ 4 per client): the client's own font file, used for
--                previews, Studio and exports. The brand's font then carries `file` (its path), next to
--                `family` and `weight` (save_brand already accepts extra keys on a font, like `original`).
-- brand-assets   the bucket also takes .woff2 / .woff / .ttf / .otf, up to 1 MB. Photos are still compressed
--                to ~200 KB in the browser before upload (CLAUDE.md rule 8).

do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.brand_assets'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%kind%'
              and pg_get_constraintdef(oid) not like '%client-logos%'
  loop
    execute format('alter table public.brand_assets drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.brand_assets
  add constraint brand_assets_kind_check check (kind in ('photo', 'logo', 'screenshot', 'scene', 'font'));

create or replace function public.brand_assets_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.brand_assets
       where client_id = new.client_id and kind = new.kind)
     >= (case new.kind when 'photo' then 24 when 'logo' then 3 when 'scene' then 200 when 'font' then 4
         else 1 end) then
    raise exception 'too_many_%', new.kind || 's' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.brand_assets_limit() from public, anon, authenticated;

update storage.buckets
   set file_size_limit = 1048576,
       allowed_mime_types = array['image/webp', 'image/jpeg', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf']
 where id = 'brand-assets';
