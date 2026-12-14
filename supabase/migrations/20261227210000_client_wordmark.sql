-- Review v2, Round E (15 Dec 2026; docs/REVIEW_V2_PLAN.md Round E, Fatima's answer Q8: an optional wide logo in
-- Client settings): the client's wordmark for the top bar of the client's review page ("breakthirty × obu.health").
-- Without one, the page shows the square logo and the client's name.
--
-- clients.wordmark_path  an image in the private client-logos bucket ({client_id}/wordmark-{n}.png|svg), ≤ 200 KB:
--                        a PNG resized in the browser to at most 640 × 96 px, or an SVG kept as uploaded. Null: none.
-- Grants / storage: none needed. authenticated already has table-wide insert / update on clients
-- (20261117130000_grants.sql) and the team's policies on client-logos cover every path in it; anon has nothing.
-- review-public reads it with the service role and sends a 1-hour signed URL.

alter table public.clients add column wordmark_path text;
alter table public.clients
  add constraint clients_wordmark_path_check check (wordmark_path is null or btrim(wordmark_path) <> '');
