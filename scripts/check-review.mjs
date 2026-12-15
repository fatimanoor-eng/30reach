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
 *
 * Round B2 (14 Dec 2026): with the service role it also checks the profile setup rules
 * (20261227180000_review_profile.sql): no date and at most one image on a profile item, no media on a bio, no banner
 * on Instagram or TikTok, one platform and the 'profile' format only on profile items, a change of part sends the
 * version back to "To review", and a comment's platform is one of the five. Same clean-up as above.
 *
 * Round C (15 Dec 2026, 20261227190000_review_rounds.sql): anonymous callers can't read review_rounds or call
 * send_review_round / send_review_update. With the service role: a new link starts in Round 1 (internal); a note
 * joins the link's current round; a reply takes its parent's round, platform and view, and a reply to a reply (or
 * across posts) is refused; a box needs a pin, is at least 1 % each way and stays inside the media; a view is one of
 * the known ones; the send functions refuse anyone not on the team; moving a post clears sent_at and moves its notes
 * to the new link's Round 1; deleting a link keeps its posts' notes. Same clean-up as above.
 *
 * Polish round (16 Dec 2026, 20261227230000_review_polish.sql): anonymous callers can't call delete_review_link().
 * With the service role: a change of a version's sound sends an approval back to "To review"; a blank or too long
 * sound is refused; a team note that @mentions someone gives them one in-app notification (never its author), a
 * client note none; delete_review_link() is refused off the team. Same clean-up as above.
 *
 * Round D (15 Dec 2026, 20261227200000_client_bio.sql): with the service role, clients.bio takes 150 characters and
 * refuses 151 or a blank one (clients_bio_check). It writes to the first client and puts its own bio back after.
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
for (const table of ["review_links", "review_posts", "review_rounds"]) {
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

// Round C: the send functions are the team's only (Polish round: and deleting a link).
for (const [fn, args] of [
  ["send_review_round", { p_link: NO_SUCH_ID, p_message: "anon check" }],
  ["send_review_update", { p_link: NO_SUCH_ID }],
  ["delete_review_link", { p_link: NO_SUCH_ID }],
]) {
  const res = await call("POST", `/rest/v1/rpc/${fn}`, {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  report(
    res.status >= 400,
    `call ${fn}()`,
    `HTTP ${res.status}${res.status >= 400 ? " (refused)" : ` — ${short(res.body)}`}`,
  );
}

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
  console.log("\nProfile setup items and comment platforms (service role, throwaway rows):\n");
  await checkProfile();
  console.log("\nReview rounds and notes (service role, throwaway rows):\n");
  await checkRounds();
  console.log("\nThe client's bio (service role, put back after):\n");
  await checkBio();
  console.log("\n@mentions in Review notes (service role, throwaway rows):\n");
  await checkMentions();
}

/** Polish round: a team note's @mentions become in-app notifications; delete_review_link() is the team's. */
async function checkMentions() {
  const linkId = crypto.randomUUID();
  const postId = crypto.randomUUID();
  let linkMade = false;
  const noteIds = [];
  const refusedWith = async (label, write, want) => {
    try {
      await write();
      report(false, label, "ACCEPTED — the database should have refused it");
    } catch (e) {
      const ok = e.message.includes(want);
      report(ok, label, ok ? `refused (${want})` : e.message);
    }
  };
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    const people = await admin(
      "GET",
      "profiles?select=id&disabled_at=is.null&order=created_at&limit=2",
    );
    if (!client || people.length < 2)
      return report("warn", "mentions", "skipped — needs a client and two active people");
    const [author, other] = people;
    await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review M ${new Date().toISOString()}`,
    });
    linkMade = true;
    await admin("POST", "review_posts", {
      id: postId,
      client_id: client.id,
      review_link_id: linkId,
      title: "Mention check",
      caption: "check-review M",
    });
    const [team] = await admin("POST", "review_comments", {
      post_id: postId,
      author_name: "Check",
      author_kind: "team",
      body: "Have a look @Someone",
      created_by: author.id,
      mentions: [other.id, author.id],
    });
    noteIds.push(team.id);
    const got = await admin(
      "GET",
      `notifications?dedupe_key=eq.mention:${team.id}&select=recipient_id,type,link,title`,
    );
    const toOther = got.filter((n) => n.recipient_id === other.id);
    report(
      toOther.length === 1 &&
        toOther[0].type === "mention" &&
        toOther[0].link === `/review/${linkId}/${postId}` &&
        toOther[0].title === "Mention check",
      "a mention notifies the person",
      `${toOther.length} notification(s)${toOther[0] ? `, ${toOther[0].type}, ${toOther[0].link === `/review/${linkId}/${postId}` ? "opens the post" : "WRONG LINK"}` : ""}`,
    );
    report(
      !got.some((n) => n.recipient_id === author.id),
      "never the note's author",
      got.some((n) => n.recipient_id === author.id) ? "AUTHOR NOTIFIED" : "not notified",
    );
    const clientNote = await admin("POST", "review_comments", {
      post_id: postId,
      author_name: "Client",
      author_kind: "client",
      body: "client",
      mentions: [other.id],
    });
    noteIds.push(clientNote[0].id);
    const none = await admin(
      "GET",
      `notifications?dedupe_key=eq.mention:${clientNote[0].id}&select=id`,
    );
    report(none.length === 0, "a client note notifies no one", `${none.length} notification(s)`);
    await refusedWith(
      "delete_review_link() off the team",
      () => admin("POST", "rpc/delete_review_link", { p_link: linkId }),
      "not_team",
    );
  } catch (err) {
    report(false, "mentions", err.message);
  } finally {
    for (const id of noteIds)
      await admin(
        "DELETE",
        `notifications?dedupe_key=eq.mention:${id}`,
        undefined,
        "return=minimal",
      ).catch(() => undefined);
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
        ? "throwaway link, post, notes and notifications deleted"
        : `delete review_links ${linkId} by hand`,
    );
  }
}

/** Round D: clients.bio takes 1–150 characters or null; a longer or blank one is refused. */
async function checkBio() {
  let client;
  try {
    [client] = await admin("GET", "clients?select=id,bio&order=created_at&limit=1");
  } catch (e) {
    return report(false, "bio column", `${e.message} — run db push first`);
  }
  if (!client) return report("warn", "bio", "skipped — no client");
  const tryBio = async (label, bio, ok) => {
    let accepted = false;
    try {
      await admin("PATCH", `clients?id=eq.${client.id}`, { bio }, "return=minimal");
      accepted = true;
    } catch (e) {
      if (ok) return report(false, label, e.message);
      const named = e.message.includes("clients_bio_check");
      return report(named, label, named ? "refused (clients_bio_check)" : e.message);
    }
    report(ok, label, ok ? "accepted" : "ACCEPTED — the database should have refused it");
    // Put the client's own bio back whatever happened.
    if (accepted)
      await admin("PATCH", `clients?id=eq.${client.id}`, { bio: client.bio }, "return=minimal");
  };
  await tryBio("a 150-character bio", "b".repeat(150), true);
  await tryBio("a 151-character bio", "b".repeat(151), false);
  await tryBio("a blank bio", "   ", false);
  const [after] = await admin("GET", `clients?id=eq.${client.id}&select=bio`);
  report(
    after?.bio === client.bio,
    "bio put back",
    after?.bio === client.bio ? "unchanged" : "CHANGED — reset it in Client settings",
  );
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
    // The message first: it names the constraint or the trigger's error (details can be the whole row).
    throw new Error(
      `${method} ${path.split("?")[0]}: HTTP ${res.status} ${data?.message ?? short(data)}`,
    );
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
    // Polish round: the sound line is the version's own content too.
    await check("a version's sound", editVersion("facebook", { sound: "original sound" }), [
      "facebook",
    ]);
    for (const [label, sound] of [
      ["a blank sound", "   "],
      ["a sound over 150 characters", "s".repeat(151)],
    ]) {
      const refused = await editVersion("facebook", { sound })().then(
        () => false,
        () => true,
      );
      report(refused, `${label} is refused`, refused ? "refused" : "SAVED");
    }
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

async function checkProfile() {
  const img = (n, type = "image") => ({ path: `check/${n}.jpg`, type, width: 1128, height: 191 });
  const linkId = crypto.randomUUID();
  const made = [];
  let linkMade = false;
  /** The write must be refused, with this error in the answer. */
  const refusedWith = async (label, write, want) => {
    try {
      await write();
      report(false, label, "ACCEPTED — the database should have refused it");
    } catch (e) {
      const ok = e.message.includes(want);
      report(ok, label, ok ? `refused (${want})` : e.message);
    }
  };
  const accepted = async (label, write) => {
    try {
      await write();
      report(true, label, "accepted");
    } catch (e) {
      report(false, label, e.message);
    }
  };
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "profile items", "skipped — no client to attach to");
    await admin("POST", "review_links", {
      id: linkId,
      client_id: client.id,
      name: `check-review B2 ${new Date().toISOString()}`,
    });
    linkMade = true;
    const newPost = (over) => {
      const id = crypto.randomUUID();
      made.push(id);
      return admin("POST", "review_posts", {
        id,
        client_id: client.id,
        review_link_id: linkId,
        caption: "",
        media: [],
        goes_live_at: null,
        kind: "profile",
        ...over,
      }).then(() => id);
    };
    const version = (postId, platform, format = "profile") =>
      admin("POST", "review_versions", { post_id: postId, platform, format, position: 0 });
    // Overnight 1.1: one item holds every part; its images say which part they are.
    const banner = (n) => ({ ...img(n), part: "banner" });
    const avatar = (n) => ({ ...img(n), part: "avatar" });

    await refusedWith(
      "profile item with a date",
      () => newPost({ media: [banner(1)], goes_live_at: "2026-12-28T17:00:00Z" }),
      "review_posts_profile_content_check",
    );
    await refusedWith(
      "profile item with two banners",
      () => newPost({ media: [banner(1), banner(2)] }),
      "review_posts_profile_content_check",
    );
    await refusedWith(
      "profile image without a part",
      () => newPost({ media: [img(1)] }),
      "review_posts_profile_content_check",
    );
    await refusedWith(
      "profile item with a video",
      () => newPost({ media: [{ ...img(1, "video"), part: "avatar" }] }),
      "review_posts_profile_content_check",
    );
    await refusedWith(
      "profile item with 3 images",
      () => newPost({ media: [banner(1), avatar(2), { ...img(3), part: "avatar" }] }),
      "review_posts_profile_content_check",
    );

    const whole = await newPost({ media: [banner(1), avatar(2)], caption: "Our bio" });
    report(true, "LinkedIn profile item", "accepted (banner + picture + bio, no date)");
    await refusedWith(
      "a profile with a banner on Instagram",
      () => version(whole, "instagram"),
      "profile_part_platform",
    );
    await refusedWith(
      "profile item, post format",
      () => version(whole, "linkedin", "images"),
      "profile_format",
    );
    await accepted("LinkedIn version", () => version(whole, "linkedin"));
    await refusedWith(
      "a second platform",
      () => version(whole, "facebook"),
      "profile_one_platform",
    );

    // A new bio sends the approved profile back, marked "changed after approval".
    await admin("PATCH", `review_versions?post_id=eq.${whole}`, { status: "approved" });
    await admin("PATCH", `review_posts?id=eq.${whole}`, { caption: "A new bio" });
    const [after] = await admin(
      "GET",
      `review_versions?post_id=eq.${whole}&select=status,changed_after_approval`,
    );
    report(
      after?.status === "to_review" && after.changed_after_approval === true,
      "bio changed: back to To review",
      `status ${after?.status}, changed_after_approval ${after?.changed_after_approval}`,
    );

    const insta = await newPost({ media: [avatar(2)], caption: "Hi" });
    await accepted("Instagram profile (picture + bio)", () => version(insta, "instagram"));
    await refusedWith(
      "Instagram profile + a banner",
      () => admin("PATCH", `review_posts?id=eq.${insta}`, { media: [avatar(2), banner(3)] }),
      "profile_part_platform",
    );

    const post = await newPost({ kind: "post", caption: "A post" });
    await refusedWith(
      "post with the profile format",
      () => version(post, "instagram"),
      "profile_format",
    );

    const comment = (platform) =>
      admin("POST", "review_comments", {
        post_id: post,
        author_name: "Check",
        author_kind: "team",
        body: "check-review",
        platform,
      });
    await refusedWith(
      "comment on 'myspace'",
      () => comment("myspace"),
      "review_comments_platform_check",
    );
    await accepted("comment on Instagram", () => comment("instagram"));
    await accepted("comment on the whole post", () => comment(null));
  } catch (err) {
    report(false, "profile items", err.message);
  } finally {
    // Versions and comments go with their post; the link last.
    await Promise.allSettled(
      made.map((id) => admin("DELETE", `review_posts?id=eq.${id}`, undefined, "return=minimal")),
    );
    if (linkMade)
      await admin("DELETE", `review_links?id=eq.${linkId}`, undefined, "return=minimal").catch(
        (e) => report(false, "clean up", `${e.message} — delete review_links ${linkId} by hand`),
      );
    const left = made.length
      ? await admin("GET", `review_posts?id=in.(${made.join(",")})&select=id`).catch(() => null)
      : [];
    report(
      Array.isArray(left) && left.length === 0,
      "clean up",
      Array.isArray(left) && left.length === 0
        ? "throwaway link, items, versions and comments deleted"
        : `delete review_links ${linkId} and its posts by hand`,
    );
  }
}

async function checkRounds() {
  const links = [crypto.randomUUID(), crypto.randomUUID()];
  const posts = [];
  const made = [];
  const refusedWith = async (label, write, want) => {
    try {
      await write();
      report(false, label, "ACCEPTED — the database should have refused it");
    } catch (e) {
      const ok = e.message.includes(want);
      report(ok, label, ok ? `refused (${want})` : e.message);
    }
  };
  try {
    const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
    if (!client) return report("warn", "review rounds", "skipped — no client to attach to");
    for (const id of links) {
      await admin("POST", "review_links", {
        id,
        client_id: client.id,
        name: `check-review C ${new Date().toISOString()}`,
      });
      made.push(id);
    }
    const roundsOf = (linkId) =>
      admin("GET", `review_rounds?link_id=eq.${linkId}&select=id,number,kind&order=number`);
    const [link] = await admin("GET", `review_links?id=eq.${links[0]}&select=current_round_id`);
    const r1 = await roundsOf(links[0]);
    report(
      r1.length === 1 &&
        r1[0].number === 1 &&
        r1[0].kind === "internal" &&
        link.current_round_id === r1[0].id,
      "a new link starts in Round 1",
      `${r1.map((r) => `${r.number} ${r.kind}`).join(", ") || "no rounds"}; current ${link.current_round_id === r1[0]?.id ? "Round 1" : link.current_round_id}`,
    );

    const newPost = async (linkId, over = {}) => {
      const id = crypto.randomUUID();
      await admin("POST", "review_posts", {
        id,
        client_id: client.id,
        review_link_id: linkId,
        caption: "check-review C",
        media: [],
        status: "in_review",
        ...over,
      });
      posts.push(id);
      return id;
    };
    const postA = await newPost(links[0], { sent_at: new Date().toISOString() });
    const postB = await newPost(links[0]);
    const note = (postId, over = {}) =>
      admin("POST", "review_comments", {
        post_id: postId,
        author_name: "Check",
        author_kind: "team",
        body: "check-review C",
        ...over,
      }).then(([row]) => row);

    const top = await note(postA, { platform: "instagram", view: "feed", pin_x: 10, pin_y: 10 });
    report(
      top.round_id === r1[0].id,
      "a note joins the current round",
      top.round_id === r1[0].id ? "Round 1" : String(top.round_id),
    );

    // The link goes to the client (what send_review_round does; it refuses the service role, below).
    const [r2] = await admin("POST", "review_rounds", {
      link_id: links[0],
      client_id: client.id,
      number: 2,
      kind: "client",
    });
    await admin("PATCH", `review_links?id=eq.${links[0]}`, { current_round_id: r2.id });
    const reply = await note(postA, { parent_id: top.id, platform: "x", view: "post" });
    report(
      reply.round_id === r1[0].id && reply.platform === "instagram" && reply.view === "feed",
      "a reply takes its parent's place",
      `round ${reply.round_id === r1[0].id ? "1" : reply.round_id}, ${reply.platform}, ${reply.view}`,
    );
    const later = await note(postA, {});
    report(
      later.round_id === r2.id,
      "after the send: Round 2",
      later.round_id === r2.id ? "Round 2" : String(later.round_id),
    );
    await refusedWith(
      "a reply to a reply",
      () => note(postA, { parent_id: reply.id }),
      "bad_parent",
    );
    await refusedWith(
      "a reply on another post",
      () => note(postB, { parent_id: top.id }),
      "bad_parent",
    );

    await refusedWith(
      "a box with no pin",
      () => note(postA, { box_w: 20, box_h: 20 }),
      "review_comments_box_check",
    );
    await refusedWith(
      "a box under 1 %",
      () => note(postA, { pin_x: 10, pin_y: 10, box_w: 0.5, box_h: 20 }),
      "review_comments_box_check",
    );
    await refusedWith(
      "a box outside the media",
      () => note(postA, { pin_x: 80, pin_y: 10, box_w: 30, box_h: 20 }),
      "review_comments_box_check",
    );
    await refusedWith(
      "one side only",
      () => note(postA, { pin_x: 10, pin_y: 10, box_w: 20 }),
      "review_comments_box_check",
    );
    const box = await note(postA, { pin_x: 20, pin_y: 30, box_w: 40.5, box_h: 25, view: "post" });
    report(
      Number(box.box_w) === 40.5 && Number(box.box_h) === 25,
      "a box inside the media",
      `${box.box_w} × ${box.box_h} at 20, 30`,
    );
    await refusedWith(
      "an unknown view",
      () => note(postA, { view: "sideways" }),
      "review_comments_note_view_check",
    );

    for (const [fn, args] of [
      ["send_review_round", { p_link: links[0], p_message: "check" }],
      ["send_review_update", { p_link: links[0] }],
    ])
      await refusedWith(`${fn}() off the team`, () => admin("POST", `rpc/${fn}`, args), "not_team");

    // Moving a post: not sent to the new link's client, and its notes go to that link's Round 1.
    await admin("PATCH", `review_posts?id=eq.${postA}`, { review_link_id: links[1] });
    const [moved] = await admin("GET", `review_posts?id=eq.${postA}&select=sent_at`);
    report(moved.sent_at === null, "a moved post isn't sent yet", `sent_at ${moved.sent_at}`);
    const [other] = await roundsOf(links[1]);
    const movedNotes = await admin("GET", `review_comments?post_id=eq.${postA}&select=round_id`);
    report(
      movedNotes.length > 0 && movedNotes.every((n) => n.round_id === other.id),
      "its notes move to the new Round 1",
      `${movedNotes.filter((n) => n.round_id === other.id).length} of ${movedNotes.length}`,
    );

    // Deleting a link keeps its posts and their notes (no round).
    await admin("DELETE", `review_links?id=eq.${links[1]}`, undefined, "return=minimal");
    made.splice(made.indexOf(links[1]), 1);
    const kept = await admin("GET", `review_comments?post_id=eq.${postA}&select=round_id`);
    report(
      kept.length === movedNotes.length && kept.every((n) => n.round_id === null),
      "deleting a link keeps the notes",
      `${kept.length} of ${movedNotes.length} kept, ${kept.filter((n) => n.round_id === null).length} with no round`,
    );
  } catch (err) {
    report(false, "review rounds", err.message);
  } finally {
    await Promise.allSettled(
      posts.map((id) => admin("DELETE", `review_posts?id=eq.${id}`, undefined, "return=minimal")),
    );
    for (const id of made)
      await admin("DELETE", `review_links?id=eq.${id}`, undefined, "return=minimal").catch((e) =>
        report(false, "clean up", `${e.message} — delete review_links ${id} by hand`),
      );
    const left = await admin("GET", `review_links?id=in.(${links.join(",")})&select=id`).catch(
      () => null,
    );
    report(
      Array.isArray(left) && left.length === 0,
      "clean up",
      Array.isArray(left) && left.length === 0
        ? "throwaway links, rounds, posts and notes deleted"
        : `delete review_links ${links.join(", ")} and their posts by hand`,
    );
  }
}

console.log(
  failures
    ? `\n✗ ${failures} check(s) failed.`
    : "\n✓ Review is closed to anonymous requests" +
        (SERVICE
          ? ", the triggers match versionsReset, profile items follow the rules, rounds and notes do too, and the bio check holds."
          : "."),
);
process.exit(failures ? 1 : 0);
