#!/usr/bin/env node
/**
 * Review check (Part 1, 10 Dec 2026; Round A, 14 Dec): an ANONYMOUS request (publishable key, no signed-in user) must not be
 * able to read or write review links / posts, or list, read, sign or upload files in the private
 * "review-media" bucket. Run after `npx supabase db push --remote`:
 *
 *   node --env-file=.env.local scripts/check-review.mjs
 *
 * Never prints the URL or the key. Writes nothing: every write it tries must be refused (if one isn't, the
 * script says what to delete).
 */

const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}

// Publishable keys go in the apikey header only (not Authorization: Bearer).
const headers = { apikey: KEY };
const redact = (text) => String(text).split(KEY).join("[redacted]").split(URL_).join("[project]");
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";
const BUCKET = "review-media";

let failures = 0;
function report(ok, label, detail) {
  if (!ok) failures++;
  console.log(
    `${ok === true ? "✓" : ok === "warn" ? "!" : "✗"} ${label.padEnd(36)} ${redact(detail)}`,
  );
}

async function call(method, path, init = {}) {
  const res = await fetch(`${URL_}${path}`, {
    method,
    ...init,
    headers: { ...headers, ...init.headers },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}
const short = (body) => JSON.stringify(body).slice(0, 120);
const refused = (status) => status === 401 || status === 403;

console.log("Anonymous requests to Review (should all be refused):\n");

// Tables: read and write.
for (const table of ["review_links", "review_posts"]) {
  const read = await call("GET", `/rest/v1/${table}?select=*&limit=1`);
  if (refused(read.status)) report(true, `read ${table}`, `HTTP ${read.status} (refused)`);
  else if (read.status === 200 && Array.isArray(read.body) && read.body.length === 0)
    report("warn", `read ${table}`, "HTTP 200 [] — no rows visible, but access wasn't refused");
  else report(false, `read ${table}`, `HTTP ${read.status} — ${short(read.body)}`);
}

const insertLink = await call("POST", "/rest/v1/review_links", {
  headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
  body: JSON.stringify({ id: NO_SUCH_ID, client_id: NO_SUCH_ID, name: "anon check" }),
});
report(
  insertLink.status >= 400,
  "insert review_links",
  insertLink.status >= 400
    ? `HTTP ${insertLink.status} (refused)`
    : `HTTP ${insertLink.status} — INSERT WAS ACCEPTED. Delete review_links ${NO_SUCH_ID}.`,
);

const insertPost = await call("POST", "/rest/v1/review_posts", {
  headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
  body: JSON.stringify({ id: NO_SUCH_ID, client_id: NO_SUCH_ID, caption: "anon check" }),
});
report(
  insertPost.status >= 400,
  "insert review_posts",
  insertPost.status >= 400
    ? `HTTP ${insertPost.status} (refused)`
    : `HTTP ${insertPost.status} — INSERT WAS ACCEPTED. Delete review_posts ${NO_SUCH_ID}.`,
);

const del = await call("DELETE", `/rest/v1/review_posts?id=neq.${NO_SUCH_ID}`, {
  headers: { Prefer: "return=representation" },
});
const deletedNothing =
  del.status >= 400 || (del.status === 200 && Array.isArray(del.body) && del.body.length === 0);
report(
  deletedNothing,
  "delete review_posts",
  deletedNothing
    ? `HTTP ${del.status} (nothing deleted)`
    : `HTTP ${del.status} — ${short(del.body)}`,
);

// Round A (14 Dec 2026): the reviewer's name and the "opened" columns. Only review-public may write the opened
// columns; anonymous callers can't change any of them.
const stampLinks = await call("PATCH", `/rest/v1/review_links?id=neq.${NO_SUCH_ID}`, {
  headers: { "Content-Type": "application/json", Prefer: "return=representation" },
  body: JSON.stringify({ client_opened_at: new Date().toISOString(), reviewer_name: "anon check" }),
});
const stampedNothing =
  stampLinks.status >= 400 ||
  (stampLinks.status === 200 && Array.isArray(stampLinks.body) && stampLinks.body.length === 0);
report(
  stampedNothing,
  "update review_links opened/reviewer",
  stampedNothing
    ? `HTTP ${stampLinks.status} (nothing changed)`
    : `HTTP ${stampLinks.status} — ROWS CHANGED: ${short(stampLinks.body)}`,
);

// Bucket: list, public URL, signed URL, signed upload URL, direct upload.
const list = await call("POST", `/storage/v1/object/list/${BUCKET}`, {
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prefix: "", limit: 1 }),
});
const listOk =
  list.status >= 400 || (list.status === 200 && Array.isArray(list.body) && !list.body.length);
report(
  listOk,
  `list ${BUCKET}`,
  `HTTP ${list.status}${listOk ? " (nothing visible)" : ` — ${short(list.body)}`}`,
);

const probe = `${NO_SUCH_ID}/${NO_SUCH_ID}/1.jpg`;
const pub = await call("GET", `/storage/v1/object/public/${BUCKET}/${probe}`);
report(
  pub.status >= 400,
  `${BUCKET} has no public URLs`,
  pub.status >= 400
    ? `HTTP ${pub.status} (not public)`
    : `HTTP ${pub.status} — the bucket is public`,
);

const sign = await call("POST", `/storage/v1/object/sign/${BUCKET}/${probe}`, {
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ expiresIn: 60 }),
});
report(
  sign.status >= 400,
  `sign a ${BUCKET} URL`,
  sign.status >= 400
    ? `HTTP ${sign.status} (refused)`
    : `HTTP ${sign.status} — ${short(sign.body)}`,
);

const signUpload = await call("POST", `/storage/v1/object/upload/sign/${BUCKET}/${probe}`, {
  headers: { "Content-Type": "application/json" },
  body: "{}",
});
report(
  signUpload.status >= 400,
  `signed upload URL for ${BUCKET}`,
  signUpload.status >= 400
    ? `HTTP ${signUpload.status} (refused)`
    : `HTTP ${signUpload.status} — anyone could get an upload URL`,
);

const upload = await call("POST", `/storage/v1/object/${BUCKET}/${probe}`, {
  headers: { "Content-Type": "image/jpeg" },
  body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
});
report(
  upload.status >= 400,
  `upload to ${BUCKET}`,
  upload.status >= 400
    ? `HTTP ${upload.status} (refused)`
    : `HTTP ${upload.status} — UPLOAD WAS ACCEPTED. Delete ${BUCKET}/${probe} in the dashboard.`,
);

console.log(
  failures ? `\n✗ ${failures} check(s) failed.` : "\n✓ Review is closed to anonymous requests.",
);
process.exit(failures ? 1 : 0);
