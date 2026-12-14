#!/usr/bin/env node
/**
 * Review check (Part 1, 10 Dec 2026; Round A, 14 Dec): an ANONYMOUS request (publishable key, no signed-in user) must not be
 * able to read or write review links / posts, or list, read, sign or upload files in the private
 * "review-media" bucket. Run after `npx supabase db push --remote`:
 *
 *   node --env-file=.env.local scripts/check-review.mjs
 *
 * Never prints the URL or the keys. The anonymous part writes nothing: every write it tries must be refused (if one
 * isn't, the script says what to delete).
 *
 * Round B1 (14 Dec 2026): with SUPABASE_SERVICE_ROLE_KEY set (Dashboard → Project Settings → API keys; never a VITE_
 * variable, never in the browser), it also checks that the "back to To review" triggers do what versionsReset() in
 * supabase/functions/_shared/review-versions.ts says (same cases as its Vitest tests). It makes a throwaway link, post
 * and versions on the first client, runs the edits, and deletes everything it made, also when a check fails:
 *
 *   SUPABASE_SERVICE_ROLE_KEY=… node --env-file=.env.local scripts/check-review.mjs
 */

const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}

// Publishable keys go in the apikey header only (not Authorization: Bearer).
const headers = { apikey: KEY };
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const redact = (text) => {
  let out = String(text).split(KEY).join("[redacted]").split(URL_).join("[project]");
  if (SERVICE) out = out.split(SERVICE).join("[redacted]");
  return out;
};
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

// ───────────────────────────────────────────── Round B1: the triggers (service role)
if (!SERVICE) {
  report(
    "warn",
    "versions triggers",
    "skipped — set SUPABASE_SERVICE_ROLE_KEY to run them against the database",
  );
} else {
  console.log("\nVersions go back to “To review” (service role, throwaway rows):\n");
  await checkTriggers();
}

async function admin(method, path, body, prefer = "return=representation") {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE,
      // Legacy service_role JWTs also go as a bearer token; the new sb_secret_ keys only as apikey.
      ...(SERVICE.startsWith("eyJ") ? { Authorization: `Bearer ${SERVICE}` } : {}),
      "Content-Type": "application/json",
      Prefer: prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new Error(`${method} ${path.split("?")[0]}: HTTP ${res.status} ${short(data)}`);
  return data;
}

async function checkTriggers() {
  const img = (n) => ({ path: `check/${n}.jpg`, type: "image", width: 1080, height: 1350 });
  const linkId = crypto.randomUUID();
  const postId = crypto.randomUUID();
  let linkMade = false;
  let postMade = false;
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "versions triggers", "skipped — no client to attach to");

    await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review ${new Date().toISOString()}`,
    });
    linkMade = true;
    await admin("POST", "review_posts", {
      id: postId,
      client_id: client.id,
      review_link_id: linkId,
      caption: "Main caption",
      media: [img(1), img(2)],
      goes_live_at: "2026-12-28T17:00:00Z",
    });
    postMade = true;
    // Same versions as the Vitest cases: Instagram uses both, Facebook its own caption, X its own media,
    // LinkedIn still to review.
    await admin("POST", "review_versions", [
      // (Every row has the same keys: PostgREST bulk inserts need that.)
      {
        post_id: postId,
        platform: "instagram",
        format: "carousel",
        caption: null,
        media: null,
        position: 0,
      },
      {
        post_id: postId,
        platform: "facebook",
        format: "photos",
        caption: "Facebook’s own",
        media: null,
        position: 1,
      },
      {
        post_id: postId,
        platform: "x",
        format: "images",
        caption: null,
        media: [img(3)],
        position: 2,
      },
      {
        post_id: postId,
        platform: "linkedin",
        format: "images",
        caption: null,
        media: null,
        position: 3,
      },
    ]);

    /** Put the decisions back: Instagram and Facebook approved, X changes asked, LinkedIn to review. */
    const decide = async () => {
      for (const [platform, status] of [
        ["instagram", "approved"],
        ["facebook", "approved"],
        ["x", "changes"],
        ["linkedin", "to_review"],
      ])
        await admin("PATCH", `review_versions?post_id=eq.${postId}&platform=eq.${platform}`, {
          status,
          changed_after_approval: false,
        });
    };
    const backToReview = async () => {
      const rows = await admin(
        "GET",
        `review_versions?post_id=eq.${postId}&select=platform,status,changed_after_approval&order=position`,
      );
      return rows;
    };
    const check = async (label, edit, expected) => {
      await decide();
      await edit();
      const rows = await backToReview();
      const got = rows
        .filter((r) => r.status === "to_review" && r.platform !== "linkedin")
        .map((r) => r.platform);
      const marks = rows.filter((r) => r.changed_after_approval).map((r) => r.platform);
      const wantMarks = expected.filter((p) => p !== "x"); // X was "changes", not approved
      const ok =
        got.join() === expected.join() &&
        marks.join() === wantMarks.join() &&
        rows.find((r) => r.platform === "linkedin")?.status === "to_review";
      report(
        ok,
        label,
        ok
          ? `back: ${got.join(", ") || "none"}`
          : `expected ${expected.join(", ") || "none"} (marked ${wantMarks.join(", ") || "none"}), got ${got.join(", ") || "none"} (marked ${marks.join(", ") || "none"})`,
      );
    };
    const editPost = (change) => () => admin("PATCH", `review_posts?id=eq.${postId}`, change);
    const editVersion = (platform, change) => () =>
      admin("PATCH", `review_versions?post_id=eq.${postId}&platform=eq.${platform}`, change);

    await check("no change: nothing goes back", editPost({ caption: "Main caption" }), []);
    await check("one version's caption", editVersion("facebook", { caption: "New" }), ["facebook"]);
    await check("main caption", editPost({ caption: "New main" }), ["instagram", "x"]);
    await check("main media", editPost({ media: [img(2), img(1)] }), ["instagram", "facebook"]);
    await check("title", editPost({ title: "Hunger" }), ["instagram", "facebook", "x"]);
    await check("goes-live date", editPost({ goes_live_at: "2026-12-29T17:00:00Z" }), [
      "instagram",
      "facebook",
      "x",
    ]);
    await check(
      "same moment, other spelling",
      editPost({ goes_live_at: "2026-12-29T17:00:00+00:00" }),
      [],
    );
    await check("a version's format", editVersion("instagram", { format: "story" }), ["instagram"]);
    await check("back to the main caption", editVersion("facebook", { caption: null }), [
      "facebook",
    ]);
  } catch (err) {
    report(false, "versions triggers", err.message);
  } finally {
    // Versions go with the post; the link last (posts keep a link otherwise).
    const cleanup = [];
    if (postMade)
      cleanup.push(admin("DELETE", `review_posts?id=eq.${postId}`, undefined, "return=minimal"));
    await Promise.allSettled(cleanup);
    if (linkMade)
      await admin("DELETE", `review_links?id=eq.${linkId}`, undefined, "return=minimal").catch(
        (e) => report(false, "clean up", `${e.message} — delete review_links ${linkId} by hand`),
      );
    const left = await admin("GET", `review_posts?id=eq.${postId}&select=id`).catch(() => null);
    report(
      Array.isArray(left) && left.length === 0,
      "clean up",
      Array.isArray(left) && left.length === 0
        ? "throwaway link, post and versions deleted"
        : `delete review_posts ${postId} and review_links ${linkId} by hand`,
    );
  }
}

console.log(
  failures
    ? `\n✗ ${failures} check(s) failed.`
    : "\n✓ Review is closed to anonymous requests" +
        (SERVICE ? ", and the triggers match versionsReset." : "."),
);
process.exit(failures ? 1 : 0);
