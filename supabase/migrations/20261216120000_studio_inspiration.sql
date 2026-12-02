-- Design with Blip, live-test fixes (2 Dec 2026): "redesign this in our brand". An inspiration image is read
-- by the vision model for its design only and never stored; this keeps that short description with the
-- person's message (layout, hierarchy, mood, photo style, a scene idea). Shape: design-chat-logic.ts
-- (Inspiration). Written by design-chat (service role); the team reads it like the rest of the message.
alter table public.studio_messages
  add column if not exists inspiration jsonb
    check (inspiration is null or jsonb_typeof(inspiration) = 'object');
