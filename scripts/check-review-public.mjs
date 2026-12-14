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
 * Never prints the URL, the key or a token. Writes nothing.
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
const redact = (text) => {
  let s = String(text).split(KEY).join("[redacted]").split(URL_).join("[project]");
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

console.log(
  failures
    ? `\n✗ ${failures} check(s) failed.`
    : "\n✓ The review link is closed to everyone without a working token.",
);
process.exit(failures ? 1 : 0);
