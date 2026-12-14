-- Review v2, Round A (Figma 24a / 24b, 14 Dec 2026): Review opens on the links. Each link knows who the client
-- reviewer is and when the client last opened it.
--
-- review_links  + reviewer_name       who reviews for the client ("Doug"). The team sets it in the link's
--                                     settings; a new link starts with the client's last link's name (app side).
--               + client_opened_at    the last time the client opened the link ("Doug opened it 2 h ago").
--               + client_opened_name  the name the client gave on that device, if any.
--
-- The opened columns are written only by the `review-public` Edge Function (service role), never by the team:
-- a team preview ("Preview as client") does not count as the client opening it.

alter table public.review_links
  add column reviewer_name text
    check (reviewer_name is null or (char_length(reviewer_name) between 1 and 60 and reviewer_name = btrim(reviewer_name))),
  add column client_opened_at timestamptz,
  add column client_opened_name text
    check (client_opened_name is null or char_length(client_opened_name) between 1 and 60);

-- The team may set the reviewer's name when it makes a link and later. Column grants only: the opened columns
-- stay out of reach (service_role already has every column).
grant insert (reviewer_name), update (reviewer_name) on public.review_links to authenticated;
