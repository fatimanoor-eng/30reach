#!/usr/bin/env node
/**
 * Review Part 2 check (11 Dec 2026): the client review link. Run after `db push` and deploying review-public:
 *
 *   node --env-file=.env.local scripts/check-review-public.mjs
 *
 * Always checks, with the publishable key only (no signed-in user):
 *   - review_links, review_posts, review_versions, review_comments and review_reads can't be read or written;
 *   - new_review_token() can't be called;
 *   - review-public refuses a made-up token and a malformed one (404 link_ended / 400).
 *
 * Optional, for the checks that need a real link (copy them from Review › Copy review link; only the part
 * after /r/):
 *   REVIEW_TOKEN=…         a working link: it loads, and no post carries a storage path or another link's id
 *   REVIEW_TOKEN_OTHER=…   a second working link: the two share no posts
 *   REVIEW_TOKEN_ENDED=…   a revoked or expired link: refused like a made-up one
 * e.g. REVIEW_TOKEN=abc… node --env-file=.env.local scripts/check-review-public.mjs
 *
 * Never prints the URL, the key or a token. Without SUPABASE_SERVICE_ROLE_KEY it writes nothing.
 *
 * Round B2 (14 Dec 2026): with SUPABASE_SERVICE_ROLE_KEY set (never a VITE_ variable, never in the browser) it makes
 * a throwaway link and an in-review post with Instagram and X versions on the first client, then decides through the
 * deployed function: load returns each version; approving Instagram approves only Instagram; a stale `seen` is
 * refused (409); "all" with changes and a platform the post doesn't have are refused (400); "Ask for changes" on X
 * saves its note on X; "approve all" approves what's left. Everything it made is deleted, also when a check fails.
 */
const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}
const TOKENS = [
  process.env.REVIEW_TOKEN,
  process.env.REVIEW_TOKEN_OTHER,
  process.env.REVIEW_TOKEN_ENDED,
];
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const redact = (text) => {
  let s = String(text).split(KEY).join("[redacted]").split(URL_).join("[project]");
  if (SERVICE) s = s.split(SERVICE).join("[redacted]");
  for (const t of TOKENS) if (t) s = s.split(t).join("[token]");
  return s;
};
const headers = { apikey: KEY };
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

let failures = 0;
function report(ok, label, detail) {
  if (ok !== true && ok !== "warn") failures++;
  console.log(
    `${ok === true ? "✓" : ok === "warn" ? "!" : "✗"} ${label.padEnd(40)} ${redact(detail)}`,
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
const publicFn = (body) =>
  call("POST", "/functions/v1/review-public", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

console.log("Anonymous requests to the review tables (should all be refused):\n");
for (const table of [
  "review_links",
  "review_posts",
  "review_versions",
  "review_comments",
  "review_reads",
]) {
  const read = await call("GET", `/rest/v1/${table}?select=*&limit=1`);
  if (read.status === 401 || read.status === 403)
    report(true, `read ${table}`, `HTTP ${read.status} (refused)`);
  else if (read.status === 200 && Array.isArray(read.body) && read.body.length === 0)
    report("warn", `read ${table}`, "HTTP 200 [] — no rows visible, but access wasn't refused");
  else report(false, `read ${table}`, `HTTP ${read.status} — ${short(read.body)}`);
}
const insert = await call("POST", "/rest/v1/review_comments", {
  headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
  body: JSON.stringify({
    post_id: NO_SUCH_ID,
    author_name: "anon",
    author_kind: "client",
    body: "x",
  }),
});
report(
  insert.status >= 400,
  "insert review_comments",
  insert.status >= 400
    ? `HTTP ${insert.status} (refused)`
    : `HTTP ${insert.status} — INSERT WAS ACCEPTED`,
);
const rpc = await call("POST", "/rest/v1/rpc/new_review_token", {
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ p_link: NO_SUCH_ID }),
});
report(
  rpc.status >= 400,
  "call new_review_token()",
  `HTTP ${rpc.status}${rpc.status >= 400 ? " (refused)" : ""}`,
);

console.log("\nThe review-public function:\n");
const madeUp = "x".repeat(43);
const bad = await publicFn({ action: "load", token: madeUp });
if (bad.status === 404 && bad.body?.error !== "link_ended") {
  console.log("✗ review-public isn't deployed yet (HTTP 404).");
  process.exit(1);
}
report(
  bad.status === 404 && bad.body?.error === "link_ended",
  "a made-up token",
  `HTTP ${bad.status} ${short(bad.body)}`,
);
const malformed = await publicFn({ action: "load", token: "../../etc" });
report(
  malformed.status === 400,
  "a malformed token",
  `HTTP ${malformed.status} ${short(malformed.body)}`,
);
const comment = await publicFn({
  action: "comment",
  token: madeUp,
  post_id: NO_SUCH_ID,
  name: "check",
  body: "check",
});
report(
  comment.status === 404,
  "comment with a made-up token",
  `HTTP ${comment.status} ${short(comment.body)}`,
);

const ids = async (token, label) => {
  const res = await publicFn({ action: "load", token });
  if (res.status !== 200 || !Array.isArray(res.body?.posts)) {
    report(false, label, `HTTP ${res.status} ${short(res.body)}`);
    return null;
  }
  const leaks = JSON.stringify(res.body).match(/"(path|client_id|review_link_id|share_token)"/g);
  report(
    !leaks,
    label,
    leaks
      ? `answer includes ${[...new Set(leaks)].join(", ")}`
      : `HTTP 200, “${res.body.link?.name}”, ${res.body.posts.length} post(s), no storage paths`,
  );
  return new Set(res.body.posts.map((p) => p.id));
};

if (process.env.REVIEW_TOKEN) {
  const mine = await ids(process.env.REVIEW_TOKEN, "a working link loads");
  if (mine && process.env.REVIEW_TOKEN_OTHER) {
    const other = await ids(process.env.REVIEW_TOKEN_OTHER, "a second working link loads");
    if (other) {
      const shared = [...mine].filter((id) => other.has(id));
      report(
        !shared.length,
        "the two links share no posts",
        shared.length ? `${shared.length} shared` : "none shared",
      );
    }
  }
} else console.log("! REVIEW_TOKEN not set: skipped the working-link checks");

if (process.env.REVIEW_TOKEN_ENDED) {
  const res = await publicFn({ action: "load", token: process.env.REVIEW_TOKEN_ENDED });
  report(
    res.status === 404 && res.body?.error === "link_ended",
    "a revoked or expired link",
    `HTTP ${res.status} ${short(res.body)}`,
  );
} else console.log("! REVIEW_TOKEN_ENDED not set: skipped the revoked / expired check");

// ───────────────────────────────────────────── Round B2: deciding per platform (service role)
async function admin(method, path, body, prefer = "return=representation") {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE,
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
    throw new Error(
      `${method} ${path.split("?")[0]}: HTTP ${res.status} ${data?.message ?? short(data)}`,
    );
  return data;
}

async function checkDecide() {
  const img = (n) => ({ path: `check/${n}.jpg`, type: "image", width: 1080, height: 1350 });
  const linkId = crypto.randomUUID();
  const postId = crypto.randomUUID();
  let linkMade = false;
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "deciding per platform", "skipped — no client");
    const [link] = await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review-public ${new Date().toISOString()}`,
    });
    linkMade = true;
    const token = link.share_token;
    TOKENS.push(token);
    await admin("POST", "review_posts", {
      id: postId,
      client_id: client.id,
      review_link_id: linkId,
      caption: "check-review-public",
      media: [img(1), img(2)],
      goes_live_at: "2026-12-28T17:00:00Z",
      status: "in_review",
    });
    await admin("POST", "review_versions", [
      { post_id: postId, platform: "instagram", format: "carousel", position: 0 },
      { post_id: postId, platform: "x", format: "images", position: 2 },
    ]);

    const load = async () => {
      const res = await publicFn({ action: "load", token });
      return res.body?.posts?.find((p) => p.id === postId) ?? null;
    };
    const seenOf = (post) =>
      Object.fromEntries((post?.versions ?? []).map((v) => [v.platform, v.updated_at]));
    const statuses = (post) =>
      (post?.versions ?? []).map((v) => `${v.platform} ${v.status}`).join(", ");
    const decide = (over) =>
      publicFn({
        action: "decide",
        token,
        post_id: postId,
        name: "Check",
        decision: "approved",
        ...over,
      });

    let post = await load();
    report(
      post?.versions?.length === 2 && post.versions.every((v) => v.updated_at),
      "load returns each version",
      post ? statuses(post) : "post not in the answer",
    );

    const stale = await decide({
      platform: "instagram",
      seen: { ...seenOf(post), instagram: "2000-01-01T00:00:00Z" },
    });
    report(
      stale.status === 409 && stale.body?.error === "stale",
      "an out-of-date page is refused",
      `HTTP ${stale.status} ${short(stale.body)}`,
    );
    const allChanges = await decide({
      platform: "all",
      decision: "changes",
      note: "x",
      seen: seenOf(post),
    });
    report(
      allChanges.status === 400 && allChanges.body?.field === "decision",
      "“all” is for approving only",
      `HTTP ${allChanges.status} ${short(allChanges.body)}`,
    );
    const missing = await decide({ platform: "linkedin", seen: seenOf(post) });
    report(
      missing.status === 400 && missing.body?.field === "platform",
      "a platform the post doesn't have",
      `HTTP ${missing.status} ${short(missing.body)}`,
    );

    const one = await decide({ platform: "instagram", seen: seenOf(post) });
    post = await load();
    report(
      one.status === 200 && statuses(post) === "instagram approved, x to_review",
      "approve Instagram: only Instagram",
      `HTTP ${one.status}; ${statuses(post)}`,
    );

    const changes = await decide({
      platform: "x",
      decision: "changes",
      note: "Shorter, please",
      seen: seenOf(post),
    });
    const notes = await admin(
      "GET",
      `review_comments?post_id=eq.${postId}&select=platform,body,author_kind`,
    );
    post = await load();
    report(
      changes.status === 200 &&
        statuses(post) === "instagram approved, x changes" &&
        notes.length === 1 &&
        notes[0].platform === "x",
      "changes on X, the note on X",
      `HTTP ${changes.status}; ${statuses(post)}; notes ${notes.map((n) => n.platform).join(", ")}`,
    );

    const all = await decide({ platform: "all", seen: seenOf(post) });
    post = await load();
    report(
      all.status === 200 &&
        statuses(post) === "instagram approved, x approved" &&
        post.client_status === "approved",
      "approve all: what's left",
      `HTTP ${all.status}; ${statuses(post)}; post ${post?.client_status}`,
    );
  } catch (err) {
    report(false, "deciding per platform", err.message);
  } finally {
    await admin("DELETE", `review_posts?id=eq.${postId}`, undefined, "return=minimal").catch(
      () => undefined,
    );
    if (linkMade)
      await admin("DELETE", `review_links?id=eq.${linkId}`, undefined, "return=minimal").catch(
        (e) => report(false, "clean up", `${e.message} — delete review_links ${linkId} by hand`),
      );
    const left = await admin("GET", `review_links?id=eq.${linkId}&select=id`).catch(() => null);
    report(
      Array.isArray(left) && left.length === 0,
      "clean up",
      Array.isArray(left) && left.length === 0
        ? "throwaway link, post, versions and notes deleted"
        : `delete review_links ${linkId} and its post by hand`,
    );
  }
}

if (SERVICE) {
  console.log("\nDeciding per platform (service role, throwaway link):\n");
  await checkDecide();
} else console.log("! SUPABASE_SERVICE_ROLE_KEY not set: skipped the per-platform decide checks");

console.log(
  failures
    ? `\n✗ ${failures} check(s) failed.`
    : "\n✓ The review link is closed to everyone without a working token.",
);
process.exit(failures ? 1 : 0);
