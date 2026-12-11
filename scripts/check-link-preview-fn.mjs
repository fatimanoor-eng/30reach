#!/usr/bin/env node
/**
 * Review round 2 check: link-preview must refuse callers who aren't signed in.
 *
 *   node --env-file=.env.local scripts/check-link-preview-fn.mjs
 *
 * Publishable key only, no session → expects 401. The body asks for a local address, which the function
 * would refuse anyway (400) if the auth locks were broken, so this never fetches a page. Never prints the URL
 * or key.
 */
const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}

const cases = [
  ["no token (publishable key only)", { apikey: KEY }],
  ["garbage bearer token", { apikey: KEY, Authorization: "Bearer not-a-real-jwt" }],
];

let failures = 0;
for (const [label, headers] of cases) {
  const res = await fetch(`${URL_}/functions/v1/link-preview`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ url: "http://127.0.0.1/" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) {
    console.log("✗ link-preview isn't deployed yet (HTTP 404).");
    process.exit(1);
  }
  const ok = res.status === 401 || res.status === 403;
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${label.padEnd(34)} HTTP ${res.status}${ok ? " (refused)" : ""}`);
}
console.log(
  failures
    ? `\n✗ ${failures} request(s) were not refused.`
    : "\n✓ link-preview refuses callers who aren't signed in.",
);
process.exit(failures ? 1 : 0);
