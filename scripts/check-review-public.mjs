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
 * saves its note on X; "approve all" then changes nothing (X keeps its changes). Everything it made is deleted, also when a check fails.
 *
 * Round C (15 Dec 2026): anonymous callers can't read review_rounds. With the service role it also makes a link that
 * went to the client (Round 2) with a sent post, a post not sent yet, an internal note, a hidden note and a shown one,
 * then checks through the deployed function: the load has only the sent post and the shown note (no round ids, no
 * hidden flag); a box note from the client is saved in Round 2 with its box and view; a sliver of a box and an
 * unknown view are refused (400).
 * 15 Dec fix: the decide checks run in a client round; in Round 1 a "changes" with a note must answer 404 with
 * nothing saved, and refused calls are compared with what the database held before.
 *
 * Round E (15 Dec 2026): load also sends link.reviewer_name and client.wordmark; the throwaway Round C link is then
 * revoked, and load must answer 404 link_ended with only the link's name and the client's brand (no posts), while a
 * comment on it is refused with no name.
 *
 * Polish round (16 Dec 2026): edit_note / delete_note with a made-up token answer 404, a malformed key 400. With the
 * service role, on a throwaway link with the client: a note left with a device key comes back `mine` for that key only
 * (and never with its hash); another key may not edit it (403 not_yours); its own key edits it (edited_at set) and
 * deletes another; once the team replies, it is locked (409).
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
  "review_rounds",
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
// Round F: the profile grid action checks the token like the others.
const profileBad = await publicFn({ action: "profile", token: madeUp, platform: "instagram" });
report(
  profileBad.status === 404 && profileBad.body?.error === "link_ended",
  "profile with a made-up token",
  `HTTP ${profileBad.status} ${short(profileBad.body)}`,
);

// Polish round: the client's own notes, with a made-up token or a malformed key.
const NOTE_KEY_A = "a".repeat(22) + "B".repeat(21);
const editBad = await publicFn({
  action: "edit_note",
  token: madeUp,
  note_id: NO_SUCH_ID,
  note_key: NOTE_KEY_A,
  body: "x",
});
report(
  editBad.status === 404,
  "edit_note with a made-up token",
  `HTTP ${editBad.status} ${short(editBad.body)}`,
);
const deleteBadKey = await publicFn({
  action: "delete_note",
  token: madeUp,
  note_id: NO_SUCH_ID,
  note_key: "short",
});
report(
  deleteBadKey.status === 400,
  "delete_note with a malformed key",
  `HTTP ${deleteBadKey.status} ${short(deleteBadKey.body)}`,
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
      // Round C: the client sees a post only once it's sent.
      sent_at: new Date().toISOString(),
    });
    await admin("POST", "review_versions", [
      { post_id: postId, platform: "instagram", format: "carousel", position: 0 },
      { post_id: postId, platform: "x", format: "images", position: 2 },
    ]);

    // Round C: what the database holds for the post, to prove a refused call saved nothing.
    const saved = async () => {
      const [v, n] = await Promise.all([
        admin("GET", `review_versions?post_id=eq.${postId}&select=platform,status&order=platform`),
        admin("GET", `review_comments?post_id=eq.${postId}&select=id`),
      ]);
      return `${v.map((r) => `${r.platform} ${r.status}`).join(", ")}; ${n.length} notes`;
    };
    const before = await saved();
    // Still in Round 1 (internal): the client can't decide or comment, and nothing is half-saved (15 Dec: a
    // "changes" with a note saved both, then answered 500).
    const early = await publicFn({
      action: "decide",
      token,
      post_id: postId,
      name: "Check",
      decision: "changes",
      platform: "x",
      note: "Too early",
      seen: {},
    });
    const afterEarly = await saved();
    report(
      early.status === 404 && afterEarly === before,
      "Round 1: refused, nothing saved",
      `HTTP ${early.status}; ${afterEarly === before ? "unchanged" : `CHANGED: ${afterEarly}`}`,
    );
    // Then the team sends it (what send_review_round does; it refuses the service role).
    const [r2] = await admin("POST", "review_rounds", {
      link_id: linkId,
      client_id: client.id,
      number: 2,
      kind: "client",
    });
    await admin("PATCH", `review_links?id=eq.${linkId}`, { current_round_id: r2.id });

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
    const afterStale = await saved();
    report(
      stale.status === 409 && stale.body?.error === "stale" && afterStale === before,
      "an out-of-date page is refused",
      `HTTP ${stale.status} ${short(stale.body)}; ${afterStale === before ? "nothing saved" : `SAVED: ${afterStale}`}`,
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
        changes.body?.comment?.body === "Shorter, please" &&
        statuses(post) === "instagram approved, x changes" &&
        notes.length === 1 &&
        notes[0].platform === "x",
      "changes on X, the note on X",
      `HTTP ${changes.status}; ${statuses(post)}; notes ${notes.map((n) => n.platform).join(", ")}`,
    );

    // "Approve all" approves only versions still waiting: a platform with changes asked keeps them
    // (overnight decision, 16 Dec 2026). Here Instagram is approved and X has changes, so nothing moves.
    const rows = async () => {
      const [v, n] = await Promise.all([
        admin(
          "GET",
          `review_versions?post_id=eq.${postId}&select=platform,status,updated_at,decided_by_name,decided_at,changed_after_approval&order=platform`,
        ),
        admin("GET", `review_comments?post_id=eq.${postId}&select=id,platform,body&order=id`),
      ]);
      return JSON.stringify({ v, n });
    };
    const rowsBefore = await rows();
    const all = await decide({ platform: "all", seen: seenOf(post) });
    const rowsAfter = await rows();
    post = await load();
    report(
      all.status === 200 &&
        statuses(post) === "instagram approved, x changes" &&
        post.client_status === "changes" &&
        rowsAfter === rowsBefore,
      "approve all: leaves changes asked alone",
      `HTTP ${all.status}; ${statuses(post)}; post ${post?.client_status}; ${rowsAfter === rowsBefore ? "nothing else changed" : `CHANGED: ${rowsAfter}`}`,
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

async function checkRounds() {
  const linkId = crypto.randomUUID();
  const sentId = crypto.randomUUID();
  const waitingId = crypto.randomUUID();
  let linkMade = false;
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "rounds", "skipped — no client");
    const [link] = await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review-public C ${new Date().toISOString()}`,
    });
    linkMade = true;
    const token = link.share_token;
    TOKENS.push(token);
    const post = (id, sent) =>
      admin("POST", "review_posts", {
        id,
        client_id: client.id,
        review_link_id: linkId,
        caption: "check-review-public C",
        media: [{ path: "check/1.jpg", type: "image", width: 1080, height: 1350 }],
        status: "in_review",
        sent_at: sent ? new Date().toISOString() : null,
      });
    await post(sentId, true);
    await post(waitingId, false);
    const note = (body, over = {}) =>
      admin("POST", "review_comments", {
        post_id: sentId,
        author_name: "Check",
        author_kind: "team",
        body,
        ...over,
      });
    await note("internal"); // Round 1: the team's
    const [r2] = await admin("POST", "review_rounds", {
      link_id: linkId,
      client_id: client.id,
      number: 2,
      kind: "client",
    });
    await admin("PATCH", `review_links?id=eq.${linkId}`, { current_round_id: r2.id });
    await note("hidden", { hidden_from_client: true });
    await note("shown");

    const load = await publicFn({ action: "load", token });
    const ids = (load.body?.posts ?? []).map((p) => p.id);
    report(
      load.status === 200 && ids.length === 1 && ids[0] === sentId,
      "only sent posts reach the client",
      `HTTP ${load.status}; ${ids.includes(sentId) ? "sent post in" : "sent post MISSING"}, ${ids.includes(waitingId) ? "unsent post IN" : "unsent post out"}`,
    );
    // Round F: the profile grid only for a platform a post on this link has; this link's own posts never come
    // back as "approved" (the page adds them itself).
    const noPlatform = await publicFn({ action: "profile", token, platform: "instagram" });
    report(
      noPlatform.status === 404 && noPlatform.body?.error === "post_not_found",
      "profile: a platform no post on the link has",
      `HTTP ${noPlatform.status} ${short(noPlatform.body)}`,
    );
    await admin("POST", "review_versions", {
      post_id: sentId,
      platform: "instagram",
      format: "post",
      status: "approved",
    });
    const grid = await publicFn({ action: "profile", token, platform: "instagram" });
    const gridKeys = Object.keys(grid.body ?? {})
      .sort()
      .join(",");
    report(
      grid.status === 200 &&
        gridKeys === "approved,followers,pulled_at,real" &&
        Array.isArray(grid.body.real) &&
        grid.body.real.length <= 12 &&
        !grid.body.approved.some((t) => t.key === sentId),
      "profile: the grid for a platform on the link",
      `HTTP ${grid.status}; keys ${gridKeys || short(grid.body)}; ${grid.body?.real?.length ?? "?"} pulled, ${grid.body?.approved?.length ?? "?"} approved`,
    );
    // Round D: the profile previews need the client's bio (a string, or null when none is set yet).
    const sent = load.body?.client ?? {};
    report(
      "bio" in sent && (sent.bio === null || typeof sent.bio === "string"),
      "the client's bio is sent",
      "bio" in sent
        ? `bio: ${sent.bio === null ? "null (none set)" : `${sent.bio.length} characters`}`
        : "NO bio key — redeploy review-public",
    );
    // Round E: the page's top bar and name prompt need the reviewer's name and the client's wide logo (null if none).
    const linkSent = load.body?.link ?? {};
    report(
      "reviewer_name" in linkSent && "wordmark" in sent,
      "reviewer name and wide logo are sent",
      "reviewer_name" in linkSent && "wordmark" in sent
        ? `reviewer_name: ${linkSent.reviewer_name === null ? "null" : "set"}, wordmark: ${sent.wordmark === null ? "null (none set)" : "a signed URL"}`
        : "MISSING reviewer_name or wordmark — redeploy review-public",
    );
    const notes = load.body?.posts?.find((p) => p.id === sentId)?.comments ?? [];
    report(
      notes.map((n) => n.body).join() === "shown",
      "no internal or hidden notes",
      `notes: ${notes.map((n) => n.body).join(", ") || "none"}`,
    );
    report(
      !notes.some((n) => "round_id" in n || "hidden_from_client" in n),
      "no round ids or hidden flags",
      notes.length ? Object.keys(notes[0]).join(", ") : "no notes",
    );

    const comment = (over) =>
      publicFn({
        action: "comment",
        token,
        post_id: sentId,
        name: "Check",
        body: "check-review-public C box",
        pin_x: 20,
        pin_y: 30,
        ...over,
      });
    const boxed = await comment({ box_w: 40, box_h: 25, view: "post" });
    const [saved] = await admin(
      "GET",
      `review_comments?post_id=eq.${sentId}&author_kind=eq.client&select=round_id,box_w,box_h,view`,
    );
    report(
      boxed.status === 200 &&
        saved?.round_id === r2.id &&
        Number(saved.box_w) === 40 &&
        Number(saved.box_h) === 25 &&
        saved.view === "post",
      "a client box note, in Round 2",
      `HTTP ${boxed.status}; ${saved ? `${saved.round_id === r2.id ? "Round 2" : saved.round_id}, ${saved.box_w} × ${saved.box_h}, ${saved.view}` : "not saved"}`,
    );
    const sliver = await comment({ box_w: 0.5, box_h: 25 });
    report(
      sliver.status === 400 && sliver.body?.field === "box",
      "a sliver of a box is refused",
      `HTTP ${sliver.status} ${short(sliver.body)}`,
    );
    const view = await comment({ view: "sideways" });
    report(
      view.status === 400 && view.body?.field === "view",
      "an unknown view is refused",
      `HTTP ${view.status} ${short(view.body)}`,
    );

    // Round E (23i): once revoked, load says which link ended and whose it was, and nothing else; any other action
    // on it is refused as before, with no name.
    await admin("PATCH", `review_links?id=eq.${linkId}`, { revoked_at: new Date().toISOString() });
    const ended = await publicFn({ action: "load", token });
    const keys = Object.keys(ended.body ?? {})
      .sort()
      .join(",");
    report(
      ended.status === 404 &&
        ended.body?.error === "link_ended" &&
        ended.body?.link?.name === link.name &&
        typeof ended.body?.client?.name === "string" &&
        keys === "client,error,link" &&
        Object.keys(ended.body.link).join() === "name",
      "an ended link: its name, no posts",
      `HTTP ${ended.status}; keys ${keys}; link ${ended.body?.link ? Object.keys(ended.body.link).join() : "none"}`,
    );
    const endedComment = await comment({});
    report(
      endedComment.status === 404 &&
        endedComment.body?.error === "link_ended" &&
        !("link" in (endedComment.body ?? {})),
      "an ended link: comment refused",
      `HTTP ${endedComment.status} ${short(endedComment.body)}`,
    );
  } catch (err) {
    report(false, "rounds", err.message);
  } finally {
    for (const id of [sentId, waitingId])
      await admin("DELETE", `review_posts?id=eq.${id}`, undefined, "return=minimal").catch(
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
        ? "throwaway link, rounds, posts and notes deleted"
        : `delete review_links ${linkId} and its posts by hand`,
    );
  }
}

async function checkOwnNotes() {
  const linkId = crypto.randomUUID();
  const postId = crypto.randomUUID();
  const KEY_B = "c".repeat(43);
  let linkMade = false;
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "own notes", "skipped — no client");
    const [link] = await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review-public P ${new Date().toISOString()}`,
    });
    linkMade = true;
    const token = link.share_token;
    TOKENS.push(token);
    await admin("POST", "review_posts", {
      id: postId,
      client_id: client.id,
      review_link_id: linkId,
      caption: "check-review-public P",
      media: [{ path: "check/1.jpg", type: "image", width: 1080, height: 1350 }],
      status: "in_review",
      sent_at: new Date().toISOString(),
    });
    const [r2] = await admin("POST", "review_rounds", {
      link_id: linkId,
      client_id: client.id,
      number: 2,
      kind: "client",
    });
    await admin("PATCH", `review_links?id=eq.${linkId}`, { current_round_id: r2.id });

    const leave = (body) =>
      publicFn({
        action: "comment",
        token,
        post_id: postId,
        name: "Check",
        body,
        note_key: NOTE_KEY_A,
      });
    const first = await leave("first");
    const second = await leave("second");
    const firstId = first.body?.comment?.id;
    const secondId = second.body?.comment?.id;
    report(
      first.status === 200 && !!firstId && first.body.comment.mine === true,
      "a note left with a key is mine",
      `HTTP ${first.status} ${short(first.body)}`,
    );
    const asA = await publicFn({ action: "load", token, note_key: NOTE_KEY_A });
    const asB = await publicFn({ action: "load", token, note_key: KEY_B });
    const notesOf = (res) => res.body?.posts?.[0]?.comments ?? [];
    report(
      notesOf(asA).every((c) => c.mine === true) &&
        notesOf(asB).every((c) => c.mine === false) &&
        !/client_key_hash/.test(JSON.stringify(asA.body)),
      "mine only for its own key, never the hash",
      `as A: ${notesOf(asA)
        .map((c) => c.mine)
        .join(",")}; as B: ${notesOf(asB)
        .map((c) => c.mine)
        .join(",")}`,
    );
    const stranger = await publicFn({
      action: "edit_note",
      token,
      note_id: firstId,
      note_key: KEY_B,
      body: "not mine",
    });
    report(
      stranger.status === 403 && stranger.body?.error === "not_yours",
      "another key may not edit it",
      `HTTP ${stranger.status} ${short(stranger.body)}`,
    );
    const edited = await publicFn({
      action: "edit_note",
      token,
      note_id: firstId,
      note_key: NOTE_KEY_A,
      body: "first, changed",
    });
    report(
      edited.status === 200 &&
        edited.body?.comment?.body === "first, changed" &&
        !!edited.body?.comment?.edited_at,
      "its own key edits it",
      `HTTP ${edited.status} ${short(edited.body)}`,
    );
    const deleted = await publicFn({
      action: "delete_note",
      token,
      note_id: secondId,
      note_key: NOTE_KEY_A,
    });
    const gone = await admin("GET", `review_comments?id=eq.${secondId}&select=id`);
    report(
      deleted.status === 200 && Array.isArray(gone) && gone.length === 0,
      "its own key deletes another",
      `HTTP ${deleted.status}; ${Array.isArray(gone) && gone.length === 0 ? "gone" : "STILL THERE"}`,
    );
    await admin("POST", "review_comments", {
      post_id: postId,
      author_name: "Check",
      author_kind: "team",
      body: "reply",
      parent_id: firstId,
      round_id: r2.id,
    });
    const locked = await publicFn({
      action: "edit_note",
      token,
      note_id: firstId,
      note_key: NOTE_KEY_A,
      body: "too late",
    });
    report(
      locked.status === 409 && locked.body?.error === "locked",
      "locked once the team replies",
      `HTTP ${locked.status} ${short(locked.body)}`,
    );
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
        ? "throwaway link, post and notes deleted"
        : `delete review_links ${linkId} and its posts by hand`,
    );
  }
}

if (SERVICE) {
  console.log("\nDeciding per platform (service role, throwaway link):\n");
  await checkDecide();
  console.log("\nRounds: what the client sees (service role, throwaway link):\n");
  await checkRounds();
  console.log("\nThe client's own notes (service role, throwaway link):\n");
  await checkOwnNotes();
} else console.log("! SUPABASE_SERVICE_ROLE_KEY not set: skipped the per-platform decide checks");

console.log(
  failures
    ? `\n✗ ${failures} check(s) failed.`
    : "\n✓ The review link is closed to everyone without a working token.",
);
process.exit(failures ? 1 : 0);
