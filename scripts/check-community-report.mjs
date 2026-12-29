#!/usr/bin/env node
/**
 * Community week report check (15 Dec 2026; 20261228000000_community_report.sql,
 * 20261228010000_community_report_highlights.sql, 20261228020000_community_time.sql and, 29 Dec,
 * 20261228030000_community_logs_own.sql): an ANONYMOUS request (publishable key, no signed-in user) must not
 * be able to read or write the logged work or the reports, call the report functions, or list, read, sign or upload
 * files in the private "community-shots" bucket. Run after `npx supabase db push --remote`:
 *
 *   node --env-file=.env.local scripts/check-community-report.mjs
 *
 * Never prints the URL or the keys. The anonymous part writes nothing: every write it tries must be refused (if one
 * isn't, the script says what to delete).
 *
 * With SUPABASE_SERVICE_ROLE_KEY set (in .env.local; never a VITE_ variable, never in the browser) it also checks the
 * database rules on throwaway rows of the first client (weeks in January 2020, so no real week is touched), and
 * deletes them after, also when a check fails: a week starts on a Monday; a draft over 64 KB is refused; "frozen"
 * needs frozen_at; a frozen report can't be changed; a log's screenshot sits in its client's logs/ folder, its link is
 * https and it says something; the report functions refuse anyone off the team. Time: a log's and an entry's time is
 * 1 minute to 24 hours, a note at most 300 characters, and community_week_final() says a week is finalized only
 * once its report is (the RLS policies use it to lock time in finalized weeks). Logs (29 Dec): the service role (no
 * user) still changes and deletes a log in a finalized week, so cleanup and delete-client keep working. "Only your own
 * log" and "nothing in a finalized week" need a signed-in teammate, which this script doesn't have.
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
const BUCKET = "community-shots";

let failures = 0;
function report(ok, label, detail) {
  if (!ok) failures++;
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
const refused = (status) => status === 401 || status === 403;
const json = { "Content-Type": "application/json" };

console.log("Anonymous requests to the Community week report (should all be refused):\n");

// Tables: read, insert, update, delete.
for (const table of ["community_logs", "community_reports", "community_time"]) {
  const read = await call("GET", `/rest/v1/${table}?select=*&limit=1`);
  if (refused(read.status)) report(true, `read ${table}`, `HTTP ${read.status} (refused)`);
  else if (read.status === 200 && Array.isArray(read.body) && read.body.length === 0)
    report("warn", `read ${table}`, "HTTP 200 [] — no rows visible, but access wasn't refused");
  else report(false, `read ${table}`, `HTTP ${read.status} — ${short(read.body)}`);
}

for (const [table, row] of [
  [
    "community_logs",
    {
      id: NO_SUCH_ID,
      client_id: NO_SUCH_ID,
      kind: "dm",
      platform: "instagram",
      what: "anon check",
      done_on: "2026-12-14",
    },
  ],
  ["community_reports", { client_id: NO_SUCH_ID, week_start: "2026-12-14", data: {} }],
  ["community_time", { client_id: NO_SUCH_ID, done_on: "2026-12-14", minutes: 30 }],
]) {
  const ins = await call("POST", `/rest/v1/${table}`, {
    headers: { ...json, Prefer: "return=minimal" },
    body: JSON.stringify(row),
  });
  report(
    ins.status >= 400,
    `insert ${table}`,
    ins.status >= 400
      ? `HTTP ${ins.status} (refused)`
      : `HTTP ${ins.status} — INSERT WAS ACCEPTED. Delete it from ${table} (client ${NO_SUCH_ID}).`,
  );
}

for (const [table, patch] of [
  ["community_logs", { what: "anon check" }],
  ["community_reports", { data: { anon: true } }],
  ["community_posts", { reply_url: "https://example.com", highlight: true }],
  ["community_time", { minutes: 1 }],
]) {
  const upd = await call("PATCH", `/rest/v1/${table}?id=neq.${NO_SUCH_ID}`, {
    headers: { ...json, Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  const none =
    upd.status >= 400 || (upd.status === 200 && Array.isArray(upd.body) && !upd.body.length);
  report(
    none,
    `update ${table}`,
    none ? `HTTP ${upd.status} (nothing changed)` : `HTTP ${upd.status} — ${short(upd.body)}`,
  );
}

for (const table of ["community_logs", "community_reports", "community_time"]) {
  const del = await call("DELETE", `/rest/v1/${table}?id=neq.${NO_SUCH_ID}`, {
    headers: { Prefer: "return=representation" },
  });
  const none =
    del.status >= 400 || (del.status === 200 && Array.isArray(del.body) && !del.body.length);
  report(
    none,
    `delete ${table}`,
    none ? `HTTP ${del.status} (nothing deleted)` : `HTTP ${del.status} — ${short(del.body)}`,
  );
}

// The report's functions are the team's only.
for (const [fn, args] of [
  ["set_community_extras", { p_post: NO_SUCH_ID, p_reply_url: null, p_highlight: true }],
  ["set_community_highlight", { p_post: NO_SUCH_ID, p_outcome: "anon", p_shot_path: null }],
  [
    "freeze_community_report",
    { p_client: NO_SUCH_ID, p_week: "2026-12-07", p_data: { v: "1", numbers: {} } },
  ],
  ["community_report_cleanup", { p_client: NO_SUCH_ID }],
  ["community_week_final", { p_client: NO_SUCH_ID, p_day: "2026-12-14" }],
]) {
  const res = await call("POST", `/rest/v1/rpc/${fn}`, {
    headers: json,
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
  headers: json,
  body: JSON.stringify({ prefix: "", limit: 1 }),
});
const listOk =
  list.status >= 400 || (list.status === 200 && Array.isArray(list.body) && !list.body.length);
report(
  listOk,
  `list ${BUCKET}`,
  `HTTP ${list.status}${listOk ? " (nothing visible)" : ` — ${short(list.body)}`}`,
);

const probe = `${NO_SUCH_ID}/logs/${NO_SUCH_ID}-1.jpg`;
const pub = await call("GET", `/storage/v1/object/public/${BUCKET}/${probe}`);
report(
  pub.status >= 400,
  `${BUCKET} has no public URLs`,
  pub.status >= 400
    ? `HTTP ${pub.status} (not public)`
    : `HTTP ${pub.status} — the bucket is public`,
);

const sign = await call("POST", `/storage/v1/object/sign/${BUCKET}/${probe}`, {
  headers: json,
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
  headers: json,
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

// ───────────────────────────────────────────── database rules (service role)
if (!SERVICE) {
  report("warn", "report rules", "skipped — set SUPABASE_SERVICE_ROLE_KEY to run them");
} else {
  console.log("\nWeek report rules (service role, throwaway rows):\n");
  await checkRules();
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
    throw new Error(
      `${method} ${path.split("?")[0]}: HTTP ${res.status} ${data?.message ?? short(data)}`,
    );
  return data;
}

async function checkRules() {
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
  const [client] = await admin("GET", "clients?select=id&order=created_at&limit=1");
  if (!client) return report("warn", "report rules", "skipped — needs a client");
  const c = client.id;
  const WEEK = "2020-01-06"; // a Monday
  const OTHER = "2020-01-13";
  const logId = crypto.randomUUID();
  const cleanUp = async () => {
    await admin("DELETE", `community_reports?client_id=eq.${c}&week_start=in.(${WEEK},${OTHER})`);
    await admin("DELETE", `community_logs?id=eq.${logId}`);
    await admin(
      "DELETE",
      `community_time?client_id=eq.${c}&done_on=in.(${WEEK},${OTHER},2020-01-08)`,
    );
  };
  try {
    await cleanUp(); // a run that stopped half-way
    await refusedWith(
      "a week starts on a Monday",
      () => admin("POST", "community_reports", { client_id: c, week_start: "2020-01-07" }),
      "community_reports_week_start_check",
    );
    await accepted("a draft", () =>
      admin("POST", "community_reports", { client_id: c, week_start: WEEK, data: { next: "x" } }),
    );
    await refusedWith(
      "a draft over 64 KB",
      () =>
        admin("PATCH", `community_reports?client_id=eq.${c}&week_start=eq.${WEEK}`, {
          // Random, so compression can't bring it under the limit.
          data: {
            next: Buffer.from(
              Array.from({ length: 110_000 }, () => Math.floor(Math.random() * 256)),
            ).toString("base64"),
          },
        }),
      "bad_report",
    );
    await refusedWith(
      "frozen without frozen_at",
      () =>
        admin("POST", "community_reports", { client_id: c, week_start: OTHER, status: "frozen" }),
      "community_reports_frozen_check",
    );
    await accepted("freeze a draft", () =>
      admin("PATCH", `community_reports?client_id=eq.${c}&week_start=eq.${WEEK}`, {
        status: "frozen",
        frozen_at: new Date().toISOString(),
        data: { v: 1, numbers: {} },
      }),
    );
    await refusedWith(
      "change a frozen report",
      () =>
        admin("PATCH", `community_reports?client_id=eq.${c}&week_start=eq.${WEEK}`, {
          data: { v: 1, numbers: {}, changed: true },
        }),
      "report_frozen",
    );
    const log = {
      id: logId,
      client_id: c,
      kind: "dm",
      platform: "instagram",
      what: "check-community-report",
      done_on: "2020-01-06",
    };
    await refusedWith(
      "a log's screenshot in another folder",
      () => admin("POST", "community_logs", { ...log, shot_path: `${c}/posts/x.jpg` }),
      "community_logs_shot_check",
    );
    await refusedWith(
      "a log's link is https",
      () => admin("POST", "community_logs", { ...log, url: "http://example.com" }),
      "community_logs_url_check",
    );
    await refusedWith(
      "a log says something",
      () => admin("POST", "community_logs", { ...log, what: "   " }),
      "community_logs_what_check",
    );
    await accepted("a log with its screenshot", () =>
      admin("POST", "community_logs", {
        ...log,
        shot_path: `${c}/logs/${logId}-1.jpg`,
        outcome: "They replied",
      }),
    );
    await refusedWith(
      "a log's time is at most 24 hours",
      () => admin("PATCH", `community_logs?id=eq.${logId}`, { minutes: 1441 }),
      "community_logs_minutes_check",
    );
    await accepted("a log's time", () =>
      admin("PATCH", `community_logs?id=eq.${logId}`, { minutes: 30 }),
    );
    // WEEK is finalized and the log has no owner: the service role isn't limited (owner guard, RLS).
    await accepted("service role changes a finalized week's log", () =>
      admin("PATCH", `community_logs?id=eq.${logId}`, { what: "check-community-report (changed)" }),
    );
    const time = { client_id: c, done_on: OTHER, minutes: 45, note: "check-community-report" };
    await refusedWith(
      "added time is at least 1 minute",
      () => admin("POST", "community_time", { ...time, minutes: 0 }),
      "community_time_minutes_check",
    );
    await refusedWith(
      "added time's note is short",
      () => admin("POST", "community_time", { ...time, note: "x".repeat(301) }),
      "community_time_note_check",
    );
    await accepted("added time", () => admin("POST", "community_time", time));
    // WEEK was finalized above: a Wednesday in it is locked; the week after isn't.
    const final = async (day) =>
      admin("POST", "rpc/community_week_final", { p_client: c, p_day: day });
    const [locked, open] = [await final("2020-01-08"), await final(OTHER)];
    report(
      locked === true && open === false,
      "a finalized week locks its time",
      `finalized week ${locked}, next week ${open}`,
    );
    for (const [fn, args] of [
      ["set_community_extras", { p_post: NO_SUCH_ID, p_reply_url: null, p_highlight: true }],
      ["set_community_highlight", { p_post: NO_SUCH_ID, p_outcome: null, p_shot_path: null }],
      ["freeze_community_report", { p_client: c, p_week: OTHER, p_data: { v: "1", numbers: {} } }],
      ["community_report_cleanup", { p_client: c }],
    ])
      await refusedWith(`${fn}() off the team`, () => admin("POST", `rpc/${fn}`, args), "not_team");
  } catch (e) {
    report(false, "report rules", e.message);
  } finally {
    try {
      await cleanUp();
    } catch (e) {
      report(
        false,
        "clean up",
        `${e.message} — delete community_reports weeks ${WEEK} / ${OTHER}, log ${logId} and January 2020 community_time rows by hand`,
      );
    }
  }
}

console.log(
  failures
    ? `\n${failures} check${failures === 1 ? "" : "s"} failed.`
    : "\nAll refused: anonymous callers can't reach the week report.",
);
process.exit(failures ? 1 : 0);
