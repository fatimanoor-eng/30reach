-- Brand B4 (1 Dec 2026, Figma 18c "Next to competitors" + pillar stats). How everyone in the client's space
-- looks, from competitors' top posts in a pull, and which of the client's pillars those posts are about.
-- Worked out once per pull, when the Brand page first opens on it (never in the background), by the
-- brand-insights Edge Function: Groq vision on one contact sheet (style words) + one Groq text call (pillar
-- labels + Blip's note). No Firecrawl credits. Deleted with its pull, so the keep-2-pulls rule still holds.
--
-- pull_looks   one row per pull
--   brands       [{key: "client" | competitor id, name, palette: [hex…], colours: "navy + white", style}]
--   note         Blip's note ("Everyone else is blue and white…"); null if the text call failed
--   pillars      [{id, name, share, posts, format, multiple}]  share of competitors' top posts in that pillar,
--                the format that wins there and by how much (vs the median of those top posts)
--   pillars_key  the client's pillars these stats were made for (ids + names); different now → "Update"
--   missing      parts that failed (["style"], ["note", "pillars"]); Try again redoes only those

create table public.pull_looks (
  pull_id uuid primary key references public.pulls on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  brands jsonb not null default '[]'::jsonb check (jsonb_typeof(brands) = 'array'),
  note text check (note is null or char_length(note) <= 400),
  pillars jsonb not null default '[]'::jsonb check (jsonb_typeof(pillars) = 'array'),
  pillars_key text not null default '',
  missing text[] not null default '{}',
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pull_looks_client_idx on public.pull_looks (client_id, created_at desc);

alter table public.pull_looks enable row level security;
-- Read by the team; written only by brand-insights (service role).
grant select on public.pull_looks to authenticated;
grant select, insert, update, delete on public.pull_looks to service_role;
create policy "team: read pull looks" on public.pull_looks
  for select to authenticated using ((select public.is_team()));
