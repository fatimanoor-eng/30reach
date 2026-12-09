#!/usr/bin/env node
/**
 * Slice 19c / 19f check: community-start, -task, -finish, -trends and -ideas must refuse callers who aren't signed in.
 *
 *   node --env-file=.env.local scripts/check-community-fns.mjs
 *
 * Publishable key only, no session → expects 401 from each. Refused calls never reach Firecrawl,
 * so this costs 0 credits. Never prints the URL or key.
 */
const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
  process.exit(1);
}

let failures = 0;
for (const fn of [
  "community-start",
  "community-task",
  "community-finish",
  "community-trends",
  "community-ideas",
]) {
  const res = await fetch(`${URL_}/functions/v1/${fn}`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: "x", taskId: 1, runId: "x", preview: true }),
    signal: AbortSignal.timeout(20_000),
  });
  const ok = res.status === 401 || res.status === 403;
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${fn.padEnd(17)} HTTP ${res.status}${ok ? " (refused)" : ""}`);
}
console.log(
  failures
    ? `\n✗ ${failures} function(s) did not refuse.`
    : "\n✓ All community functions refuse callers who aren't signed in.",
);
process.exit(failures ? 1 : 0);
