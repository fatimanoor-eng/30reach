-- Review v2, Round D (15 Dec 2026; docs/REVIEW_V2_PLAN.md Round D, Fatima's answer: a bio typed once in Client
-- settings): the client's bio, shown on every profile preview in Review (Instagram, Facebook, X, LinkedIn, TikTok),
-- cut to each platform's limit in the app (BIO_LIMIT). review-public sends it with the client's name and logo.
--
-- clients.bio  1–150 characters (Instagram's limit, the longest that is shown whole), or null (no bio yet: the
--              previews show grey bars). Trimmed by the app; the check refuses only blank or too long.
-- Grants: none needed. authenticated already has table-wide insert / update on clients (20261117130000_grants.sql)
-- and RLS "team: full access" covers it; anon has nothing on clients.

alter table public.clients add column bio text;
alter table public.clients
  add constraint clients_bio_check check (bio is null or (char_length(bio) <= 150 and btrim(bio) <> ''));
