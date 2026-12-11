// `link-preview` Edge Function (Review round 2, 11 Dec 2026): the card for a link post (Facebook, X, LinkedIn),
// so the Review preview can show it. Plain fetch of the page, no Firecrawl, no credits, nothing stored here (the
// browser saves the card with the post).
//
// POST { url } →
//   200 { title, image }   either may be null (the preview then shows a plain card with the domain)
//   400 { error: "bad_url" }   not http(s), a private / local address, odd port, or credentials in it
//
// Who can call it: signed-in team members only (verify_jwt = true, withSupabase({ auth: "user" }), is_team()).
// Safety: 5 s for everything, at most 512 KB of HTML read, at most 3 redirects, and every address (each redirect
// too, and what its name resolves to) must be on the public internet.
import { json, readJson, requireTeam, withSupabase } from "../_shared/server.ts";
import {
  blockedHost,
  MAX_REDIRECTS,
  PAGE_MAX,
  parseCard,
  parseRequest,
  privateIpv4,
  privateIpv6,
  TIMEOUT_MS,
} from "./logic.ts";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const EMPTY = { title: null, image: null };

/** Does the name resolve only to public addresses? (No resolver in this runtime: the name rules stand alone.) */
async function publicHost(hostname: string): Promise<boolean> {
  if (blockedHost(hostname)) return false;
  const resolve = (Deno as unknown as { resolveDns?: typeof Deno.resolveDns }).resolveDns;
  if (typeof resolve !== "function" || /^[\d.]+$/.test(hostname) || hostname.includes(":"))
    return true;
  const [v4, v6] = await Promise.all([
    resolve(hostname, "A").catch(() => [] as string[]),
    resolve(hostname, "AAAA").catch(() => [] as string[]),
  ]);
  if (!v4.length && !v6.length) return false;
  return !v4.some(privateIpv4) && !v6.some(privateIpv6);
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => undefined);
  const all = new Uint8Array(Math.min(size, max));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at));
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

async function fetchCard(start: URL, signal: AbortSignal) {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!(await publicHost(url.hostname))) return EMPTY;
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      await res.body?.cancel();
      if (!next) return EMPTY;
      const parsed = parseRequest({ url: new URL(next, url).toString() });
      if ("error" in parsed) return EMPTY;
      url = parsed.url;
      continue;
    }
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) {
      await res.body?.cancel();
      return EMPTY;
    }
    return parseCard(await readCapped(res, PAGE_MAX), url);
  }
  return EMPTY;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const parsed = parseRequest(await readJson(req));
    if ("error" in parsed) return json(parsed, 400);

    // One clock for everything (the name lookups can't be aborted, so the race also stops waiting for them).
    const controller = new AbortController();
    let timer = 0;
    const late = new Promise<typeof EMPTY>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(EMPTY);
      }, TIMEOUT_MS);
    });
    try {
      return json(await Promise.race([fetchCard(parsed.url, controller.signal), late]));
    } catch {
      return json(EMPTY);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }),
};
