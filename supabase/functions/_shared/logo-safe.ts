// The only way functions reach the logo code (fix 26 Nov 2026). logo-image.ts pulls in ImageScript and its
// WebAssembly codecs; loading it at start-up once took scan-site down for every request. Here it's loaded
// on first use, inside try/catch and a time limit, and every call is wrapped too: any failure → null, the
// caller carries on without a logo (initials). Nothing in this file can throw.
import type { LogoCandidate } from "./logo-logic.ts";
import type { SupabaseClient } from "./server.ts";

type LogoTools = typeof import("./logo-image.ts");

let loading: Promise<LogoTools | null> | null = null;

/** Load the image code once; null if it can't load (or takes over 8 s). */
export function loadLogoTools(): Promise<LogoTools | null> {
  loading ??= Promise.race([
    import("./logo-image.ts").catch((e) => {
      console.error(`logo tools unavailable: ${(e as Error)?.message ?? e}`);
      return null;
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8_000)),
  ]).then((tools) => {
    if (!tools) loading = null; // try again on a later request
    return tools;
  });
  return loading;
}

/** saveLogo, but never throws: null = no logo (initials). */
export async function saveLogoSafely(
  admin: SupabaseClient,
  candidates: readonly LogoCandidate[],
  path: string,
): Promise<string | null> {
  if (candidates.length === 0) return null;
  try {
    const tools = await loadLogoTools();
    return tools ? await tools.saveLogo(admin, candidates, path) : null;
  } catch (e) {
    console.error(`logo skipped: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

/** A signed URL for a saved logo, or null; never throws. */
export async function signedLogoUrlSafely(
  admin: SupabaseClient,
  path: string | null,
): Promise<string | null> {
  if (!path) return null;
  try {
    const { data } = await admin.storage.from("client-logos").createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

/**
 * B5 fix: a picture → a stored-size JPEG if it's a real photo. "unavailable" when the image code can't load
 * (the caller then keeps the old size check instead of losing every photo); null when it isn't a photo.
 */
export async function photoSafely(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null | "unavailable"> {
  try {
    const tools = await loadLogoTools();
    if (!tools) return "unavailable";
    return await tools.photoJpeg(bytes);
  } catch (e) {
    console.error(`photo check skipped: ${(e as Error)?.message ?? e}`);
    return "unavailable";
  }
}

/** B5: the homepage screenshot as a stored-size JPEG, or null (no screenshot; never throws). */
export async function screenshotSafely(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const tools = await loadLogoTools();
    return tools ? await tools.screenshotJpeg(bytes) : null;
  } catch (e) {
    console.error(`screenshot skipped: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

/**
 * Logo fix (2 Dec): a bitmap mark (PNG / JPEG / GIF) → a square PNG of `px` (transparent padding), or null
 * if it can't be read or isn't square enough. Never throws.
 */
export async function squarePngSafely(bytes: Uint8Array, px: number): Promise<Uint8Array | null> {
  try {
    const tools = await loadLogoTools();
    return tools ? await tools.squarePng(bytes, "logo", px) : null;
  } catch (e) {
    console.error(`mark skipped: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

/** Design with Blip: a FLUX scene as a stored-size JPEG, or null (no scene; never throws). */
export async function sceneSafely(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const tools = await loadLogoTools();
    return tools ? await tools.sceneJpeg(bytes) : null;
  } catch (e) {
    console.error(`scene skipped: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

/** wordmarkPng, but never throws: null = no wordmark square. */
export async function wordmarkPngSafely(
  bytes: Uint8Array,
  bgHex: string,
  px?: number,
  altHex: string | null = null,
): Promise<Uint8Array | null> {
  try {
    const tools = await loadLogoTools();
    return tools ? await tools.wordmarkPng(bytes, bgHex, px, altHex) : null;
  } catch (e) {
    console.error(`wordmark skipped: ${(e as Error)?.message ?? e}`);
    return null;
  }
}
