-- Design with Blip (2 Dec 2026, Figma 19m / 19n / M28d): Studio as a conversation.
--
-- studio_chats     one conversation per row, per client ("Recent" on 19m). The open post (visual_id) is
--                  set by the app when someone opens an option.
-- studio_messages  the turns. Written only by the design-chat Edge Function (service role); the team reads.
--                  A Blip turn keeps its 4 option drafts (options), or the change it made to the open post
--                  (visual_id + before: the spec as it was, so Undo can put it back).
-- usage_events     kind 'scene' / provider 'workers_ai' with `units` (Workers AI neurons): "Scenes today
--                  N left" is today's (UTC) sum against the free 10,000.
-- brand_assets     kind 'scene' (FLUX backgrounds, source 'ai'), in the brand-assets bucket, ≤ 200 per client
--                  (scenes don't take the 24 photo places).
-- visuals          change_reason / version reason 'blip': every Blip change is its own version (never merged
--                  like hand edits), noted with what was asked.

-- ───────────────────────────────────────────── chats
create table public.studio_chats (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients on delete cascade,
  title text not null default '' check (char_length(title) <= 120),
  platform text check (platform in ('instagram', 'tiktok', 'linkedin', 'facebook', 'x', 'youtube')),
  size text check (size in ('4:5', '1:1', '9:16', 'doc')),
  visual_id uuid references public.visuals on delete set null,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_chats_client_idx on public.studio_chats (client_id, updated_at desc);

alter table public.studio_chats enable row level security;
grant select, delete on public.studio_chats to authenticated;
grant update (visual_id, title) on public.studio_chats to authenticated;
grant select, insert, update, delete on public.studio_chats to service_role;
create policy "team: studio chats" on public.studio_chats
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- The open post must belong to the same client.
create function public.studio_chats_check()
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
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.studio_chats_check() from public, anon, authenticated;
create trigger studio_chats_check
  before insert or update on public.studio_chats
  for each row execute function public.studio_chats_check();

-- ───────────────────────────────────────────── messages
create table public.studio_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.studio_chats on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  role text not null check (role in ('user', 'blip')),
  body text not null default '' check (char_length(body) <= 2000),
  chips jsonb check (chips is null or jsonb_typeof(chips) = 'array'),
  options jsonb check (options is null or jsonb_typeof(options) = 'array'),
  change jsonb check (change is null or jsonb_typeof(change) = 'object'),
  visual_id uuid references public.visuals on delete set null,
  before jsonb check (before is null or jsonb_typeof(before) = 'object'),
  scene jsonb check (scene is null or jsonb_typeof(scene) = 'object'),
  photo jsonb check (photo is null or jsonb_typeof(photo) = 'object'),
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  check (pg_column_size(options) <= 60000 and pg_column_size(before) <= 200000)
);
create index studio_messages_chat_idx on public.studio_messages (chat_id, created_at);

alter table public.studio_messages enable row level security;
grant select on public.studio_messages to authenticated;
grant select, insert, update, delete on public.studio_messages to service_role;
create policy "team: read studio messages" on public.studio_messages
  for select to authenticated using ((select public.is_team()));

-- ───────────────────────────────────────────── usage: Workers AI scenes
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.usage_events'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) like '%kind%' or pg_get_constraintdef(oid) like '%provider%')
  loop
    execute format('alter table public.usage_events drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.usage_events
  add column if not exists units int not null default 0 check (units >= 0),
  add constraint usage_events_kind_check
    check (kind in ('pull', 'handle_check', 'scan', 'competitor_search', 'groq', 'scene')),
  add constraint usage_events_provider_check
    check (provider in ('firecrawl', 'groq', 'workers_ai'));

-- ───────────────────────────────────────────── brand_assets: scenes
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.brand_assets'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) like '%kind%' or pg_get_constraintdef(oid) like '%source%')
  loop
    execute format('alter table public.brand_assets drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.brand_assets
  add constraint brand_assets_kind_check check (kind in ('photo', 'logo', 'screenshot', 'scene')),
  add constraint brand_assets_kind_bucket_check
    check ((kind = 'logo') = (bucket = 'client-logos')),
  add constraint brand_assets_source_check check (source in ('upload', 'website', 'instagram', 'ai'));

create or replace function public.brand_assets_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.brand_assets
       where client_id = new.client_id and kind = new.kind)
     >= (case new.kind when 'photo' then 24 when 'logo' then 3 when 'scene' then 200 else 1 end) then
    raise exception 'too_many_%', new.kind || 's' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.brand_assets_limit() from public, anon, authenticated;

-- ───────────────────────────────────────────── versions: 'blip'
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.visuals'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%change_reason%'
  loop
    execute format('alter table public.visuals drop constraint %I', c.conname);
  end loop;
  for c in select conname from pg_constraint
            where conrelid = 'public.visual_versions'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%reason%' and pg_get_constraintdef(oid) not like '%note%'
  loop
    execute format('alter table public.visual_versions drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.visuals
  add constraint visuals_change_reason_check
    check (change_reason in ('create', 'option', 'edit', 'restore', 'attach', 'blip'));
alter table public.visual_versions
  add constraint visual_versions_reason_check
    check (reason in ('create', 'option', 'edit', 'restore', 'attach', 'blip'));
