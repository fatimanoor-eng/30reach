// Cloudflare Workers AI (Design with Blip, 2 Dec 2026): FLUX.1 schnell scenes. Free plan: 10,000 neurons a
// day, requests fail once they're used up (design-chat-logic.ts counts them). Secrets: CF_ACCOUNT_ID and
// CF_AI_TOKEN (a token with the "Workers AI" permission only). Never returned or logged.
import { SCENE_STEPS } from "./design-chat-logic.ts";
import { deadline } from "./logo-fetch.ts";

export const sceneConfigured = () =>
  !!Deno.env.get("CF_ACCOUNT_ID") && !!Deno.env.get("CF_AI_TOKEN");

/** One 1024 × 1024 JPEG for `prompt`, or null (not configured, out of allowance, slow, refused). */
export async function fluxScene(prompt: string): Promise<Uint8Array | null> {
  const account = Deno.env.get("CF_ACCOUNT_ID");
  const token = Deno.env.get("CF_AI_TOKEN");
  if (!account || !token) return null;
  const ctrl = new AbortController();
  const work = (async () => {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: SCENE_STEPS }),
        signal: ctrl.signal,
      },
    );
    const body = (await res.json().catch(() => null)) as { result?: { image?: string } } | null;
    if (!res.ok || typeof body?.result?.image !== "string") {
      console.error(`flux: refused (${res.status})`);
      return null;
    }
    const bin = atob(body.result.image);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  })();
  const image = await deadline(work, 30_000, null);
  ctrl.abort();
  return image;
}
