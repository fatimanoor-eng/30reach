-- Notifications N1 (30 Nov 2026). Team only; client links come later. See docs/STATUS.md › Notifications.
--
-- notifications          one row per person per event. People only see, mark read and delete their own.
--                        The browser never creates them: database triggers (N2: comments, mentions, cards
--                        sent) and server functions (pull-finish: "your pull finished"; credits / pull-finish:
--                        "credits are low") do, and never for the person's own action.
--   type                 mention · comment · reply · card_sent · pull_finished · credits_low
--   actor_id             who did it; null = a notice from Blip (pull finished, credits low)
--   title / detail       what it's about ("Holiday eating, no guilt") / extra ("214 posts from 6 brands, 71 credits")
--   link                 the page inside the client ("/calendar?date=…&card=…&comment=…"); null = no client page
--   dedupe_key           one per recipient: "pull_finished:<pull>", "credits_low:<period>:20" … so a retried
--                        function can't notify twice
--   read_at / emailed_at read in the app / sent by email (N4)
-- notification_settings  one row per person: email on/off per type, the daily summary, time zone (N4 / N5).
--
-- Realtime: notifications is added to the supabase_realtime publication; Realtime applies the same RLS, so a
-- browser only receives its own rows.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles on delete cascade,
  actor_id uuid references public.profiles on delete set null,
  client_id uuid references public.clients on delete cascade,
  type text not null
    check (type in ('mention', 'comment', 'reply', 'card_sent', 'pull_finished', 'credits_low')),
  card_id uuid references public.calendar_cards on delete cascade,
  idea_id uuid references public.ideas on delete cascade,
  pull_id uuid references public.pulls on delete set null,
  comment_id uuid,
  title text check (title is null or char_length(title) <= 200),
  detail text check (detail is null or char_length(detail) <= 300),
  link text check (link is null or char_length(link) <= 300),
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) <= 120),
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (recipient_id, dedupe_key)
);
create index notifications_recipient_created_idx on public.notifications (recipient_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;

alter table public.notifications enable row level security;
grant select, delete on public.notifications to authenticated;
-- Only "read" can change from the browser.
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.notifications to service_role;

create policy "own: read" on public.notifications
  for select to authenticated
  using (recipient_id = (select auth.uid()) and (select public.is_team()));
create policy "own: mark read" on public.notifications
  for update to authenticated
  using (recipient_id = (select auth.uid()) and (select public.is_team()))
  with check (recipient_id = (select auth.uid()));
create policy "own: delete" on public.notifications
  for delete to authenticated
  using (recipient_id = (select auth.uid()));

alter publication supabase_realtime add table public.notifications;

-- ───────────────────────────────────────────── per-person settings (used from N4)
create table public.notification_settings (
  user_id uuid primary key references public.profiles on delete cascade,
  email_mention boolean not null default true,
  email_card_sent boolean not null default true,
  email_comment boolean not null default false,
  email_pull_finished boolean not null default false,
  email_credits_low boolean not null default false,
  daily_summary boolean not null default true,
  time_zone text not null default 'America/New_York' check (char_length(time_zone) <= 64),
  last_summary_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.notification_settings enable row level security;
grant select on public.notification_settings to authenticated;
-- Not last_summary_at: only the daily-summary function (service role) writes that.
grant insert (user_id, email_mention, email_card_sent, email_comment, email_pull_finished,
  email_credits_low, daily_summary, time_zone, updated_at) on public.notification_settings to authenticated;
grant update (email_mention, email_card_sent, email_comment, email_pull_finished, email_credits_low,
  daily_summary, time_zone, updated_at) on public.notification_settings to authenticated;
grant select, insert, update, delete on public.notification_settings to service_role;

create policy "own: read" on public.notification_settings
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_team()));
create policy "own: create" on public.notification_settings
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.is_team()));
create policy "own: change" on public.notification_settings
  for update to authenticated
  using (user_id = (select auth.uid()) and (select public.is_team()))
  with check (user_id = (select auth.uid()));
