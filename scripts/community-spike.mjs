#!/usr/bin/env node
/**
 * Community spike (Slice 19a, 8 Dec 2026): public posts for a watchlist (hashtags, search terms,
 * subreddits) + trending sources, via Firecrawl Alexandria. Results: docs/INTEGRATIONS.md → "Community spike".
 *
 * One step per command, so every paid call is a deliberate choice:
 *
 *   node --env-file=.env.local scripts/community-spike.mjs credits        # balance                                   (0)
 *   node --env-file=.env.local scripts/community-spike.mjs ig-hashtag     # ScrapeCreators instagram/hashtag-posts   (1)
 *   node --env-file=.env.local scripts/community-spike.mjs ig-hashtag-p2  # same, page 2 via cursor                  (1)
 *   node --env-file=.env.local scripts/community-spike.mjs ig-recent      # AnyAPI instagram/hashtag-recent-posts    (5)
 *   node --env-file=.env.local scripts/community-spike.mjs tt-search      # ScrapeCreators tiktok/search-videos      (1)
 *   node --env-file=.env.local scripts/community-spike.mjs rd-new         # ScrapeCreators reddit/subreddit-posts new (1)
 *   node --env-file=.env.local scripts/community-spike.mjs rd-top         # same, top of the week                    (1)
 *   node --env-file=.env.local scripts/community-spike.mjs rd-rising      # same, rising                             (1)
 *   node --env-file=.env.local scripts/community-spike.mjs rd-search      # ScrapeCreators reddit/search-posts       (1)
 *   node --env-file=.env.local scripts/community-spike.mjs rd-missing     # made-up subreddit                        (0–1)
 *   node --env-file=.env.local scripts/community-spike.mjs x-search       # AnyAPI twitter/search (OR query)         (5)
 *   node --env-file=.env.local scripts/community-spike.mjs tt-trending    # AnyAPI tiktok/trending-hashtags, health  (5)
 *   node --env-file=.env.local scripts/community-spike.mjs g-related      # firecrawl-trends trends/related_queries  (5)
 *
 * Terms: --tag=glp1 --sub=Semaglutide --q="compounded semaglutide" --x="(glp1 OR semaglutide)".
 * Numbers in brackets are the team's catalogue price in Firecrawl credits; the real cost is logged.
 *
 * Safety:
 * - The API key is read from the environment and only ever placed in the Authorization header.
 *   Everything printed or saved goes through redact() first.
 * - Budget cap: a step refuses to run when the logged total plus its price would pass CAP (30).
 * - Paid steps refuse to run twice (a saved result in .spike/ blocks a re-run) unless you pass --again.
 * - Raw responses are saved to .spike/ (gitignored); every call's creditsCost is appended to
 *   .spike/community-costs.log.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const API = "https://api.firecrawl.dev/v2";
const OUT_DIR = ".spike";
const COST_LOG = join(OUT_DIR, "community-costs.log");
const CAP = 30;

const args = process.argv.slice(2);
const step = args.find((a) => !a.startsWith("--"));
const flag = (name) =>
  args
    .find((a) => a.startsWith(`--${name}=`))
    ?.split("=")
    .slice(1)
    .join("=");
const TAG = (flag("tag") ?? "glp1").replace(/^#/, "");
const SUB = (flag("sub") ?? "Semaglutide").replace(/^r\//i, "");
const QUERY = flag("q") ?? "compounded semaglutide";
const X_QUERY = flag("x") ?? "(glp1 OR semaglutide)";
const AGAIN = args.includes("--again");

const KEY = process.env.FIRECRAWL_API_KEY;
if (!KEY) {
  console.error(
    "FIRECRAWL_API_KEY is not set. Run with: node --env-file=.env.local scripts/community-spike.mjs <step>",
  );
  process.exit(1);
}

const redact = (text) => String(text).split(KEY).join("[redacted]");
const log = (...parts) =>
  console.log(
    redact(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p, null, 2))).join(" ")),
  );
const short = (value, n = 70) => {
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s && s.length > n ? `${s.slice(0, n)}…` : s;
};

function save(name, data) {
  mkdirSync(OUT_DIR, { recursive: true });
  const file = join(
    OUT_DIR,
    `community-${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  writeFileSync(file, redact(JSON.stringify(data, null, 2)));
  log(`Saved raw response → ${file}`);
}

function latestSaved(name) {
  if (!existsSync(OUT_DIR)) return null;
  const files = readdirSync(OUT_DIR)
    .filter((f) => f.startsWith(`community-${name}-2`))
    .sort();
  return files.length ? join(OUT_DIR, files.at(-1)) : null;
}

function spent() {
  if (!existsSync(COST_LOG)) return 0;
  return readFileSync(COST_LOG, "utf8")
    .split("\n")
    .map((l) => Number(l.match(/creditsCost=(\d+)/)?.[1] ?? 0))
    .reduce((a, b) => a + b, 0);
}

async function firecrawl(method, path, body) {
  const started = Date.now();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { nonJsonBody: text.slice(0, 2000) };
  }
  return { status: res.status, json, ms: Date.now() - started };
}

/** Best-guess one-line summary of an item from any of the providers. */
function line(p) {
  const unix = p.created_utc ?? p.create_time ?? p.createdUtc ?? p.taken_at ?? null;
  const date =
    typeof unix === "number"
      ? new Date(unix * 1000).toISOString()
      : (unix ?? p.create_time_utc ?? "?");
  const text = p.title ?? p.caption ?? p.desc ?? p.text ?? p.hashtag_name ?? p.query ?? "";
  const st = p.statistics ?? {};
  const counts = [
    ["likes", p.like_count ?? p.likeCount ?? p.ups ?? st.digg_count],
    [
      "comm",
      p.comment_count ??
        p.num_comments ??
        p.replyCount ??
        st.comment_count ??
        p.edge_media_to_comment?.count,
    ],
    ["by", p.owner?.username ?? p.author?.unique_id ?? p.author ?? p.authorUsername],
    ["r/", p.subreddit],
    ["value", p.value],
  ]
    .filter(([, v]) => v !== undefined && v !== null && typeof v !== "object")
    .map(([k, v]) => `${k} ${v}`)
    .join(" ");
  return `  ${String(date).slice(0, 20)} | ${short(text)} | ${counts}`;
}

async function call(name, provider, capability, options, price) {
  if (!AGAIN && latestSaved(name)) {
    log(`${name} already ran (${latestSaved(name)}). Pass --again to run it once more.`);
    return;
  }
  const before = spent();
  if (before + price > CAP) {
    log(`Refused: ${before} spent + ${price} would pass the ${CAP}-credit cap.`);
    return;
  }
  log(`Calling ${provider}/${capability} with ${JSON.stringify(options)} (spent so far ${before})`);
  const { status, json, ms } = await firecrawl("POST", "/scrape", {
    alexandria: { provider, capability, options },
  });
  save(name, { request: { provider, capability, options }, status, ms, json });

  const result = json.data?.alexandria?.[0] ?? {};
  const cost = json.data?.creditsCost ?? result.creditsCost ?? "?";
  log(`HTTP ${status}  success=${json.success}  ${ms} ms  creditsCost=${cost}`);
  appendFileSync(
    COST_LOG,
    `${new Date().toISOString()}\t${name}\t${provider}/${capability}\tcreditsCost=${cost}\n`,
  );
  if (result.error) log("Error:", result.error);
  if (result.requiresAction) log("Requires action (terms?):", result.requiresAction);

  const data = result.data ?? {};
  const top = Object.keys(data).sort();
  if (top.length) log("Top-level fields:", top);
  const list = [
    data.posts,
    data.reels,
    data.search_item_list,
    data.output?.data?.items,
    data.output?.data?.posts,
    data.output?.data?.hashtags,
    data.output?.data?.rising,
    data.output?.data,
    data.rising,
    data.top,
  ].find(Array.isArray);
  if (!list) {
    log("No list found. Data (short):", short(data, 1500));
    return;
  }
  log(`Items on this page: ${list.length}`);
  const keys = new Set();
  list.forEach((p) => Object.keys(p ?? {}).forEach((k) => keys.add(k)));
  log("Fields across items:", [...keys].sort());
  list.forEach((p) => log(line(p)));
  const next =
    data.cursor ?? data.after ?? data.output?.data?.nextCursor ?? data.output?.nextCursor;
  if (next !== undefined) log("Next cursor:", short(next, 80));
}

function savedData(name) {
  const file = latestSaved(name);
  if (!file) throw new Error(`Run ${name} first.`);
  return JSON.parse(readFileSync(file, "utf8")).json?.data?.alexandria?.[0]?.data ?? {};
}

const steps = {
  credits: async () => {
    const { status, json } = await firecrawl("GET", "/team/credit-usage");
    if (status !== 200) return log(`HTTP ${status}`, json.error ?? json);
    const d = json.data ?? {};
    log(
      `Remaining: ${d.remainingCredits} / plan ${d.planCredits} · spike logged so far: ${spent()} (cap ${CAP})`,
    );
  },
  "ig-hashtag": () =>
    call(
      "ig-hashtag",
      "scrapecreators",
      "instagram/hashtag-posts",
      { hashtag: TAG, date_posted: "last-week" },
      1,
    ),
  "ig-hashtag-p2": () => {
    const cursor = savedData("ig-hashtag").cursor;
    if (!cursor) throw new Error("ig-hashtag returned no cursor.");
    return call(
      "ig-hashtag-p2",
      "scrapecreators",
      "instagram/hashtag-posts",
      { hashtag: TAG, date_posted: "last-week", cursor },
      1,
    );
  },
  "ig-recent": () =>
    call("ig-recent", "anyapi", "instagram/hashtag-recent-posts", { hashtag: TAG }, 5),
  "tt-search": () =>
    call(
      "tt-search",
      "scrapecreators",
      "tiktok/search-videos",
      { query: `#${TAG}`, date_posted: "this-week", trim: true },
      1,
    ),
  "rd-new": () =>
    call(
      "rd-new",
      "scrapecreators",
      "reddit/subreddit-posts",
      { subreddit: SUB, sort: "new", trim: true },
      1,
    ),
  "rd-top": () =>
    call(
      "rd-top",
      "scrapecreators",
      "reddit/subreddit-posts",
      { subreddit: SUB, sort: "top", timeframe: "week", trim: true },
      1,
    ),
  "rd-rising": () =>
    call(
      "rd-rising",
      "scrapecreators",
      "reddit/subreddit-posts",
      { subreddit: SUB, sort: "rising", trim: true },
      1,
    ),
  "rd-search": () =>
    call(
      "rd-search",
      "scrapecreators",
      "reddit/search-posts",
      { query: QUERY, sort: "relevance", timeframe: "week", trim: true },
      1,
    ),
  "rd-missing": () =>
    call(
      "rd-missing",
      "scrapecreators",
      "reddit/subreddit-posts",
      { subreddit: "zz30reachnosuchsub7q", sort: "new", trim: true },
      1,
    ),
  "x-search": () =>
    call(
      "x-search",
      "anyapi",
      "twitter/search",
      {
        query: `${X_QUERY} -filter:replies -filter:retweets lang:en min_faves:5`,
        queryType: "Latest",
      },
      5,
    ),
  "tt-trending": () =>
    call(
      "tt-trending",
      "anyapi",
      "tiktok/trending-hashtags",
      { region: "US", industry: "health", period: 7, limit: 3 },
      5,
    ),
  "g-related": () =>
    call(
      "g-related",
      "firecrawl-trends",
      "trends/related_queries",
      { keyword: TAG, geo: "US", time: "now 7-d" },
      5,
    ),
};

if (!steps[step]) {
  console.error(`Unknown step "${step ?? ""}". Steps: ${Object.keys(steps).join(", ")}`);
  process.exit(1);
}
await steps[step]();
