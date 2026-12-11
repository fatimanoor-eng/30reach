-- Review, Part 1 round 2 (11 Dec 2026): a format per platform, per-platform captions, polls, X threads, link
-- cards and LinkedIn documents (PDF). Team only, like the rest of Review (RLS unchanged: is_team()).
--
-- review_posts
--   formats   { platform: format }, e.g. { "instagram": "carousel", "x": "images" }. Picked from the media in
--             the browser, changeable per platform. Formats: instagram post | carousel | reel | story;
--             facebook text | photo | photos | video | reel | story | link; x text | images | video | poll |
--             thread | link; linkedin text | image | images | document | video | poll | link;
--             tiktok video | photo.
--   captions  { platform: caption } only where a platform's caption differs from the main one.
--   poll      { options: [2–4 strings], x_days: 1–7, linkedin: "1d" | "3d" | "1w" | "2w" } or null. The
--             question is the caption. Option lengths (X 25, LinkedIn 30) are checked in the browser.
--   thread    X thread parts 2 and on: [{ text, media: [...] }]; part 1 is X's caption and the post's media.
--   link      { url, domain, title, image } or null; title / image from the link-preview function.
--   media     up to 20 (Instagram carousels went to 20); a LinkedIn document is one { type: "pdf", pages }.
-- review-media also takes PDFs (≤ 20 MB, checked in the browser; the bucket's 50 MB cap stays).

alter table public.review_posts drop constraint if exists review_posts_media_check;
alter table public.review_posts add constraint review_posts_media_check
  check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 20);

alter table public.review_posts
  add column formats jsonb not null default '{}'::jsonb
    check (jsonb_typeof(formats) = 'object'),
  add column captions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(captions) = 'object' and pg_column_size(captions) < 400000),
  add column poll jsonb
    check (poll is null or (jsonb_typeof(poll) = 'object' and jsonb_typeof(poll -> 'options') = 'array'
      and jsonb_array_length(poll -> 'options') <= 4)),
  add column thread jsonb not null default '[]'::jsonb
    check (jsonb_typeof(thread) = 'array' and jsonb_array_length(thread) <= 24),
  add column link jsonb
    check (link is null or (jsonb_typeof(link) = 'object' and char_length(link ->> 'url') <= 2048));

grant insert (formats, captions, poll, thread, link),
  update (formats, captions, poll, thread, link)
  on public.review_posts to authenticated;

update storage.buckets
  set allowed_mime_types = array['image/jpeg', 'video/mp4', 'video/quicktime', 'application/pdf']
  where id = 'review-media';
