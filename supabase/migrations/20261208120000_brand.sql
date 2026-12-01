-- Brand B1 (1 Dec 2026, Figma 11 · Brand & Studio: 18a, 18c, 18e, 18f, M26). One brand per client, set up
-- by hand or from a starter look; the scan (B2) and competitor looks (B4) come later.
--
-- brands          one row per client (none = "not set up", 18a).
--   status          none · scanning (B2) · to_check (something still to confirm) · ready (Look + Voice
--                   confirmed: Studio unlocks; Pillars and Rules are optional)
--   source          scan · starter · manual;  starter_look  clean · bold · warm · playful · editorial · minimal
--   palette         [{role: text|bg|primary|accent|extra, hex: "#RRGGBB"}]  (text + bg required)
--   fonts           {heading: {family, weight}, body: {family, weight}}  Google Fonts families
--   voice           {description, traits[], use[], avoid[], sample}
--   pillars         [{id, name, description}]
--   confirmed       {look|voice|pillars|rules: {by, at}}  who confirmed each part, and when
--   scan / pending  the last scan and a re-scan's changes waiting for Keep / Use new (B2 / B3)
--   Rules stay in clients.content_rules (health checks already use them); the Brand page edits them there.
--   Written only through save_brand(): one part at a time, validated, confirmed with who + when.
-- brand_assets    photos (brand-assets bucket) and extra logos (client-logos bucket). ≤ 24 photos, ≤ 3 logos.
-- brand_events    the brand history: who changed or confirmed which part, when (trigger; last 200 kept).
-- brand-assets    private bucket: {client_id}/{uuid}.webp|jpg, compressed in the browser (rule 8), ≤ 300 KB.
-- usage_overview  per-client storage now counts brand-assets too (same function, one bucket added).

-- ───────────────────────────────────────────── brands
create table public.brands (
  client_id uuid primary key references public.clients on delete cascade,
  status text not null default 'none' check (status in ('none', 'scanning', 'to_check', 'ready')),
  source text check (source in ('scan', 'starter', 'manual')),
  starter_look text
    check (starter_look in ('clean', 'bold', 'warm', 'playful', 'editorial', 'minimal')),
  palette jsonb not null default '[]'::jsonb check (jsonb_typeof(palette) = 'array'),
  fonts jsonb not null default '{}'::jsonb check (jsonb_typeof(fonts) = 'object'),
  voice jsonb not null default '{}'::jsonb check (jsonb_typeof(voice) = 'object'),
  pillars jsonb not null default '[]'::jsonb check (jsonb_typeof(pillars) = 'array'),
  confirmed jsonb not null default '{}'::jsonb check (jsonb_typeof(confirmed) = 'object'),
  scan jsonb,
  pending jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles on delete set null
);

alter table public.brands enable row level security;
-- Read by the team; written only by save_brand() (security definer, below).
grant select on public.brands to authenticated;
grant select, insert, update, delete on public.brands to service_role;
create policy "team: read brands" on public.brands
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── brand_assets
create table public.brand_assets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  kind text not null check (kind in ('photo', 'logo')),
  source text not null default 'upload' check (source in ('upload', 'website', 'instagram')),
  bucket text not null check (bucket in ('brand-assets', 'client-logos')),
  path text not null unique check (char_length(path) <= 300),
  width int check (width is null or width > 0),
  height int check (height is null or height > 0),
  bytes int check (bytes is null or bytes >= 0),
  alt text check (alt is null or char_length(alt) <= 250),
  position int not null default 0,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'photo') = (bucket = 'brand-assets')),
  check (path like client_id::text || '/%')
);
create index brand_assets_client_idx on public.brand_assets (client_id, kind, position);

alter table public.brand_assets enable row level security;
grant select, delete on public.brand_assets to authenticated;
grant insert (client_id, kind, source, bucket, path, width, height, bytes, alt, position)
  on public.brand_assets to authenticated;
grant update (alt, position) on public.brand_assets to authenticated;
grant select, insert, update, delete on public.brand_assets to service_role;
create policy "team: brand assets" on public.brand_assets
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- At most 24 photos and 3 logos per client (Storage: 1 GB free).
create function public.brand_assets_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.brand_assets
       where client_id = new.client_id and kind = new.kind) >= (case new.kind when 'photo' then 24 else 3 end) then
    raise exception 'too_many_%', new.kind || 's' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger brand_assets_limit
  before insert on public.brand_assets
  for each row execute function public.brand_assets_limit();

-- ───────────────────────────────────────────── brand history
create table public.brand_events (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients on delete cascade,
  actor_id uuid references public.profiles on delete set null,
  kind text not null check (kind in ('starter', 'edit', 'confirm', 'scan', 'apply_changes')),
  parts text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index brand_events_client_idx on public.brand_events (client_id, id desc);

alter table public.brand_events enable row level security;
grant select on public.brand_events to authenticated;
grant select, insert, delete on public.brand_events to service_role;
create policy "team: read brand history" on public.brand_events
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── validation (save_brand)
-- A list of 0..max_items strings, each 1..max_len characters.
create function public.brand_text_list_ok(v jsonb, max_items int, max_len int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or (
    jsonb_typeof(v) = 'array'
    and jsonb_array_length(v) <= max_items
    and not exists (
      select 1 from jsonb_array_elements(v) e
       where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and max_len
    )
  );
$$;

create function public.brand_font_ok(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'object'
    and coalesce(v ->> 'family', '') ~ '^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$'
    and jsonb_typeof(v -> 'weight') = 'number'
    and (v ->> 'weight')::numeric in (100, 200, 300, 400, 500, 600, 700, 800, 900);
$$;

create function public.brand_part_ok(p_part text, v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_part
    when 'look' then
      jsonb_typeof(v) = 'object'
      and jsonb_typeof(v -> 'palette') = 'array'
      and jsonb_array_length(v -> 'palette') between 2 and 5
      and not exists (
        select 1 from jsonb_array_elements(v -> 'palette') c
         where jsonb_typeof(c) <> 'object'
            or coalesce(c ->> 'role', '') not in ('text', 'bg', 'primary', 'accent', 'extra')
            or coalesce(c ->> 'hex', '') !~ '^#[0-9A-F]{6}$'
      )
      -- each role once; text and background always there
      and (select count(distinct c ->> 'role') from jsonb_array_elements(v -> 'palette') c)
          = jsonb_array_length(v -> 'palette')
      and exists (select 1 from jsonb_array_elements(v -> 'palette') c where c ->> 'role' = 'text')
      and exists (select 1 from jsonb_array_elements(v -> 'palette') c where c ->> 'role' = 'bg')
      and public.brand_font_ok(v #> '{fonts,heading}')
      and public.brand_font_ok(v #> '{fonts,body}')
    when 'voice' then
      jsonb_typeof(v) = 'object'
      and char_length(coalesce(v ->> 'description', '')) between 1 and 600
      and char_length(coalesce(v ->> 'sample', '')) <= 200
      and public.brand_text_list_ok(v -> 'traits', 5, 30)
      and public.brand_text_list_ok(v -> 'use', 15, 40)
      and public.brand_text_list_ok(v -> 'avoid', 15, 40)
    when 'pillars' then
      jsonb_typeof(v) = 'array'
      and jsonb_array_length(v) <= 6
      and not exists (
        select 1 from jsonb_array_elements(v) p
         where jsonb_typeof(p) <> 'object'
            or coalesce(p ->> 'id', '') !~ '^[a-z0-9-]{1,40}$'
            or char_length(coalesce(p ->> 'name', '')) not between 1 and 40
            or char_length(coalesce(p ->> 'description', '')) > 140
      )
      and (select count(distinct p ->> 'id') from jsonb_array_elements(v) p) = jsonb_array_length(v)
    when 'rules' then true -- rules live in clients.content_rules; this only confirms them
    else false
  end;
$$;

-- ───────────────────────────────────────────── save_brand
-- Saves one part of a client's brand (creating the brand on first save) and marks it confirmed by you, now.
--   p_part   look · voice · pillars · rules (rules: confirm only)
--   p_value  look: {palette, fonts}; voice: {description, traits, use, avoid, sample}; pillars: [...]
--   p_starter  with part = look: picking a starter look (18f) → source starter, starter_look set
-- Status: ready once Look and Voice are confirmed, else to_check. Returns the saved row.
create function public.save_brand(
  p_client uuid,
  p_part text,
  p_value jsonb default null,
  p_starter text default null
)
returns public.brands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.brands;
  v_mark jsonb := jsonb_build_object('by', auth.uid(), 'at', now());
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clients where id = p_client) then
    raise exception 'no_client' using errcode = 'P0001';
  end if;
  if p_starter is not null and (p_part <> 'look'
      or p_starter not in ('clean', 'bold', 'warm', 'playful', 'editorial', 'minimal')) then
    raise exception 'bad_starter' using errcode = 'P0001';
  end if;
  if not coalesce(public.brand_part_ok(p_part, p_value), false) then
    raise exception 'bad_%', coalesce(p_part, 'part') using errcode = 'P0001';
  end if;

  insert into public.brands (client_id, source, updated_by)
  values (p_client, case when p_starter is not null then 'starter' else 'manual' end, v_uid)
  on conflict (client_id) do nothing;

  update public.brands b set
    palette = case when p_part = 'look' then p_value -> 'palette' else b.palette end,
    fonts = case when p_part = 'look' then p_value -> 'fonts' else b.fonts end,
    voice = case when p_part = 'voice' then p_value else b.voice end,
    pillars = case when p_part = 'pillars' then p_value else b.pillars end,
    source = case when p_starter is not null then 'starter' else coalesce(b.source, 'manual') end,
    starter_look = case
      when p_starter is not null then p_starter
      when p_part = 'look' then null -- the look was changed by hand: no longer "the Warm look"
      else b.starter_look end,
    confirmed = b.confirmed || jsonb_build_object(p_part, v_mark),
    updated_at = now(),
    updated_by = v_uid
  where b.client_id = p_client
  returning * into v_row;

  update public.brands b set
    status = case when b.confirmed ? 'look' and b.confirmed ? 'voice' then 'ready' else 'to_check' end
  where b.client_id = p_client
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.save_brand(uuid, text, jsonb, text) from public, anon;
grant execute on function public.save_brand(uuid, text, jsonb, text) to authenticated;

-- ───────────────────────────────────────────── history trigger
-- Records who changed or confirmed which part. Only parts whose content changed count as an edit; a save
-- that changes nothing but the confirmation is a "confirm". The last 200 events per client are kept.
create function public.brands_history()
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
      return null; -- status / timestamps only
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
revoke execute on function public.brand_assets_limit() from public, anon, authenticated;
create trigger brands_history
  after update on public.brands
  for each row execute function public.brands_history();

-- ───────────────────────────────────────────── brand-assets bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-assets', 'brand-assets', false, 307200, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "team: read brand assets" on storage.objects
  for select to authenticated
  using (bucket_id = 'brand-assets' and (select public.is_team()));
create policy "team: upload brand assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'brand-assets' and (select public.is_team()));
create policy "team: delete brand assets" on storage.objects
  for delete to authenticated
  using (bucket_id = 'brand-assets' and (select public.is_team()));

-- ───────────────────────────────────────────── usage_overview: count brand-assets per client
-- Same as 20261203120000_usage_people, with 'brand-assets' added to the per-client storage buckets.
create or replace function public.usage_overview(p_from timestamptz, p_weeks_from timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_team() then
    raise exception 'not_team' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'clients', coalesce((
      select jsonb_agg(row_to_json(c) order by c.name)
      from (
        select
          cl.id,
          cl.slug,
          cl.name,
          cl.initials,
          cl.brand_color,
          cl.is_demo,
          cl.archived_at,
          coalesce(e.credits, 0) as credits,
          coalesce(e.pull_credits, 0) as pull_credits,
          coalesce(e.check_credits, 0) as check_credits,
          coalesce(e.scan_credits, 0) as scan_credits,
          coalesce(e.groq_requests, 0) as groq_requests,
          coalesce(e.pulls, 0) as pulls,
          (select max(p.started_at) from public.pulls p
            where p.client_id = cl.id and not p.is_test and p.status in ('done', 'partial')) as last_pull,
          coalesce((
            select sum(coalesce((o.metadata ->> 'size')::bigint, 0))
            from storage.objects o
            where o.bucket_id in ('post-thumbs', 'idea-images', 'client-logos', 'brand-assets')
              and (o.name like cl.id::text || '/%' or o.name = cl.logo_path)
          ), 0) as storage_bytes,
          (select count(*) from public.posts x where x.client_id = cl.id) as posts,
          (select count(*) from public.ideas x where x.client_id = cl.id) as ideas,
          (select count(*) from public.calendar_cards x where x.client_id = cl.id) as cards
        from public.clients cl
        left join (
          select
            u.client_id,
            sum(u.credits) filter (where u.provider = 'firecrawl') as credits,
            sum(u.credits) filter (where u.kind = 'pull') as pull_credits,
            sum(u.credits) filter (where u.kind = 'handle_check') as check_credits,
            sum(u.credits) filter (where u.kind in ('scan', 'competitor_search')) as scan_credits,
            sum(u.requests) filter (where u.provider = 'groq') as groq_requests,
            count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
          from public.usage_events u
          where u.created_at >= p_from
          group by u.client_id
        ) e on e.client_id = cl.id
      ) c
    ), '[]'::jsonb),
    'weeks', coalesce((
      select jsonb_agg(
        jsonb_build_object('week', w.week, 'client_id', w.client_id, 'client_name', w.client_name,
                           'unfinished', w.unfinished, 'kind', w.kind,
                           'credits', w.credits, 'pulls', w.pulls)
        order by w.week)
      from (
        select
          (date_trunc('week', u.created_at at time zone 'America/New_York'))::date as week,
          u.client_id,
          case when u.client_id is null then u.client_name end as client_name,
          (u.client_id is null and u.client_name is null
            and u.kind in ('scan', 'competitor_search')) as unfinished,
          u.kind,
          sum(u.credits) as credits,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
        from public.usage_events u
        where u.created_at >= p_weeks_from and u.provider = 'firecrawl' and u.credits > 0
        group by 1, 2, 3, 4, 5
      ) w
    ), '[]'::jsonb),
    -- 27 Nov: a client deleted since keeps its name on its usage rows: one row per name.
    'deleted', coalesce((
      select jsonb_agg(row_to_json(d) order by d.name)
      from (
        select
          u.client_name as name,
          coalesce(sum(u.credits) filter (where u.provider = 'firecrawl'), 0) as credits,
          coalesce(sum(u.credits) filter (where u.kind = 'pull'), 0) as pull_credits,
          coalesce(sum(u.credits) filter (where u.kind = 'handle_check'), 0) as check_credits,
          coalesce(sum(u.credits) filter (where u.kind in ('scan', 'competitor_search')), 0) as scan_credits,
          coalesce(sum(u.requests) filter (where u.provider = 'groq'), 0) as groq_requests,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls
        from public.usage_events u
        where u.created_at >= p_from and u.client_id is null and u.client_name is not null
        group by u.client_name
      ) d
    ), '[]'::jsonb),
    -- 27 Nov: Add client runs that never became a client (their scan id was never claimed).
    'unfinished', (
      select jsonb_build_object(
        'runs', count(distinct u.ref_id),
        'credits', coalesce(sum(u.credits), 0))
      from public.usage_events u
      where u.created_at >= p_from and u.provider = 'firecrawl'
        and u.client_id is null and u.client_name is null
        and u.kind in ('scan', 'competitor_search')
    ),
    'unassigned', coalesce((
      select sum(u.credits) from public.usage_events u
      where u.created_at >= p_from and u.provider = 'firecrawl' and u.client_id is null
        and u.client_name is null and u.kind not in ('scan', 'competitor_search')
    ), 0),
    -- 27 Nov: who triggered what this billing month (actor; null = not recorded, before the fix).
    'people', coalesce((
      select jsonb_agg(row_to_json(p) order by p.credits desc, p.requests desc)
      from (
        select
          u.actor as id,
          pr.full_name,
          pr.email,
          coalesce(sum(u.credits) filter (where u.provider = 'firecrawl'), 0) as credits,
          count(distinct u.ref_id) filter (where u.kind = 'pull') as pulls,
          count(distinct u.ref_id) filter (where u.kind in ('scan', 'competitor_search')) as scans,
          count(*) filter (where u.kind = 'handle_check') as checks,
          coalesce(sum(u.requests) filter (where u.provider = 'groq'), 0) as requests
        from public.usage_events u
        left join public.profiles pr on pr.id = u.actor
        where u.created_at >= p_from
        group by u.actor, pr.full_name, pr.email
      ) p
    ), '[]'::jsonb)
  );
end;
$$;

