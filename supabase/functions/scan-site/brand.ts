// scan-site, mode "brand" (B2, Figma 18b / 18d / 18g): "Find the brand". Team only (checked in index.ts).
// The browser calls one step at a time, in order, so 18b's checklist is live and a reload loses one step:
//
// POST { mode: "brand", clientId, step: "site" }    claims the scan, reads the website (1 credit): logos
//        (≤ 3, client-logos/{client}/…), colours by role, fonts (Google Fonts as is; system fonts → a free
//        stand-in; anything else → a stand-in + "pick the closest match"). Keeps the page text for "voice".
//   200 { status: "ok", step, credits, found: {logos, colours, fonts[]}, steps }
//   200 { status: "unreadable", credits }            the site didn't answer: the brand goes back to 18a
//   409 { error: "busy" }                            already set up, or someone else is scanning right now
// POST { …, step: "voice" }    Groq over the page (free): voice + 3–5 pillars.   200 { status, step, found }
// POST { …, step: "photos" }   their Instagram (2 credits): ≤ 12 photos, as delivered (≤ 300 KB; rule 8).
//        Also later, alone: "Try Instagram again" (18g), for a scanned brand.    200 { status, step, credits, found }
// POST { …, step: "finish" }   status to_check (the team confirms each part, 18d); one "scan" history event.
//   400 { error: "bad_request" | "no_website" } · 409 { error: "low_credits", remaining } (start < 4, photos < 3)
//   409 { error: "not_scanning" } · 429 { error: "rate_limited", retryAfter } · 502 { error: "credits_unavailable" }
//
// POST { …, rescan: true, step }   Scan again (B3, 18h): see rescan.ts.
//
// Every credit is logged to usage_events (kind scan, this client). Nothing here posts anywhere (rule 4).

import {
  mergeNotes,
  MAX_SCAN_PHOTOS,
  paletteFromBranding,
  PHOTO_TYPES,
  photoSources,
  photosProblem,
  PHOTOS_FLOOR,
  SCAN_FLOOR,
  SCAN_TEXT_MAX,
  type ScanNotes,
  type ScanProblem,
  photoChoice,
  type PhotoSource,
  MAX_SITE_PHOTOS,
  siteImageCandidates,
  sha256Hex,
  siteFonts,
  textFingerprint,
  validateVoice,
  voiceSystem,
  voiceUser,
  VOICE_SCHEMA,
  withProblems,
} from "../_shared/brand-scan-logic.ts";
import { groqJson } from "../_shared/ai-server.ts";
import { rescan } from "./rescan.ts";
import {
  creditsGate,
  instagramHandle,
  saveProfilePicture,
  MAX_LOGOS,
  MAX_PHOTOS,
  fetchSitePhotos,
  saveScreenshot,
  keepPhoto,
  resolveFont,
  saveNotes,
} from "./scan-io.ts";
import { isUuid } from "../_shared/ai-logic.ts";
import { brandLogoFile, measureCandidates } from "../_shared/logo-fetch.ts";
import { pageCandidates, pickBrandLogos } from "../_shared/logo-pick.ts";
import { parsePage } from "../_shared/pull-logic.ts";
import { domainOf, sitePage } from "../_shared/site-logic.ts";
import {
  FirecrawlHttpError,
  FirecrawlRateLimited,
  json,
  recordUsage,
  scrapePage,
  scrapeSite,
  type SupabaseClient,
} from "../_shared/server.ts";

type BrandRow = { status: string; source: string | null; scan: ScanNotes | null };

export async function brandScan(
  admin: SupabaseClient,
  body: Record<string, unknown>,
  actor: string | null,
): Promise<Response> {
  const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
  const step = body.step;
  const steps = body.rescan === true ? RESCAN_STEPS : ["site", "voice", "photos", "finish"];
  if (!clientId || !steps.includes(step as string)) return json({ error: "bad_request" }, 400);

  const { data: client } = await admin
    .from("clients")
    .select("id, website")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return json({ error: "bad_request" }, 400);

  // Scan again (B3, 18h): same reads, but the results wait in `pending` for Keep / Use new.
  if (body.rescan === true)
    return rescan(admin, clientId, client.website, step as string, body, actor);

  if (step === "site")
    return siteStep(admin, clientId, client.website, photoChoice(body.photos), actor);

  const { data: brand } = await admin
    .from("brands")
    .select("status, source, scan")
    .eq("client_id", clientId)
    .maybeSingle<BrandRow>();
  const scanning = brand?.status === "scanning";
  // Photos may also be tried again later on a scanned brand (18g "Try Instagram again").
  const retryPhotos = step === "photos" && brand?.source === "scan" && !scanning;
  if (!brand || (!scanning && !retryPhotos)) return json({ error: "not_scanning" }, 409);
  const notes = brand.scan ?? {};

  if (step === "voice") return voiceStep(admin, clientId, notes, actor);
  if (step === "photos") return photosStep(admin, clientId, notes, actor);
  return finishStep(admin, clientId, notes, actor);
}

const RESCAN_STEPS = ["site", "voice", "photos", "finish", "apply", "discard"];

// ───────────────────────────────────────────── site: logo, colours, fonts

async function siteStep(
  admin: SupabaseClient,
  clientId: string,
  website: string | null,
  photos: PhotoSource[],
  actor: string | null,
): Promise<Response> {
  const host = website ? domainOf(website) : null;
  if (!website || !host) return json({ error: "no_website" }, 400);
  const instagram = await instagramHandle(admin, clientId);
  const withInstagram = !!instagram && photos.includes("instagram");
  const gate = await creditsGate(admin, withInstagram ? SCAN_FLOOR : 2);
  if (gate) return gate;

  const { data: claimed, error: claimError } = await admin.rpc("claim_brand_scan", {
    p_client: clientId,
    p_actor: actor,
    p_sources: { website: host, instagram, photos },
  });
  if (claimError) throw new Error(`claim_brand_scan failed (${claimError.code})`);
  if (!claimed) return json({ error: "busy" }, 409);
  let notes = claimed as ScanNotes;

  let page;
  try {
    page = await scrapeSite(`https://${host}`, {
      branding: true,
      markdown: true,
      screenshot: true,
    });
  } catch (e) {
    if (e instanceof FirecrawlRateLimited)
      return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30 }, 429);
    throw e;
  }
  if (page) {
    await recordUsage(admin, {
      kind: "scan",
      credits: page.credits,
      fn: "scan-site",
      clientId,
      actor,
    });
  }
  if (!page || (page.statusCode && page.statusCode >= 400)) {
    // Nothing to show: back to 18a ("Find the brand" / a starter look), with the reason kept.
    await saveNotes(admin, clientId, {
      status: "none",
      scan: mergeNotes(notes, { steps: { site: "failed" }, credits: page?.credits ?? 0 }),
    });
    return json({ status: "unreadable", step: "site", credits: page?.credits ?? 0 });
  }

  const branding = page.branding ?? {};
  const palette = paletteFromBranding(branding.colors as Record<string, unknown> | undefined);
  const raw = siteFonts(branding);
  const heading = await resolveFont(raw.heading, "heading");
  const body = await resolveFont(raw.body, "body");
  const logos = await saveLogos(admin, clientId, page, `https://${host}`);
  // "Their website" (2 Dec): the homepage as it looks, for Studio's style reference. 0 extra credits.
  await saveScreenshot(admin, clientId, page.screenshot);
  // B5: the site's own photos (hero, product, team) from the page we already read: 0 credits.
  const sitePhotos = photos.includes("website")
    ? await saveSitePhotos(
        admin,
        clientId,
        page.markdown,
        `https://${host}`,
        branding,
        page.metadata,
      )
    : 0;

  const problems: ScanProblem[] = [];
  if (photos.includes("website") && !sitePhotos && !withInstagram)
    problems.push({ part: "photos", reason: "none_on_site" });
  if (!logos) problems.push({ part: "logo", reason: "none" });
  if (palette.length < 3) problems.push({ part: "colours", reason: "few" });
  for (const [role, f] of [
    ["heading", heading],
    ["body", body],
  ] as const) {
    if (f.original) problems.push({ part: "font", role, original: f.original });
  }
  const meta = page.metadata;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  const text = sitePage({
    title: s(meta.title),
    description: s(meta.description),
    markdown: page.markdown,
  }).slice(0, SCAN_TEXT_MAX);
  notes = mergeNotes(notes, {
    steps: { site: "done" },
    found: {
      logos,
      colours: palette.length,
      fonts: [heading.family, body.family],
      photos: sitePhotos,
    },
    credits: page.credits,
    problems: withProblems(notes, ["logo", "colours", "font", "photos"], problems),
    text,
    // B3: what Scan again compares with.
    text_hash: await textFingerprint(text),
    site_fonts: raw,
  });
  await saveNotes(admin, clientId, { palette, fonts: { heading, body }, scan: notes });
  return json({
    status: "ok",
    step: "site",
    credits: page.credits,
    found: notes.found,
    steps: notes.steps,
  });
}

/**
 * The site's logo(s) into client-logos/{client}/ (logo fix, 2 Dec): every source on the page (Firecrawl
 * branding incl. inline SVGs, the page's icon / og / header tags, the usual icon paths), measured and ranked:
 * the site's own logo first (SVG kept), then the best square mark. As delivered, ≤ 200 KB; ≤ 3 logos.
 */
async function saveLogos(
  admin: SupabaseClient,
  clientId: string,
  page: {
    branding: Record<string, unknown> | null;
    metadata: Record<string, unknown>;
    html: string;
  },
  pageUrl: string,
): Promise<number> {
  const { data: known } = await admin
    .from("brand_assets")
    .select("hash")
    .eq("client_id", clientId)
    .eq("kind", "logo");
  const count = known?.length ?? 0;
  const room = Math.max(0, MAX_LOGOS - count);
  if (!room) return count;
  const hashes = new Set((known ?? []).map((k) => k.hash as string));
  const found = await measureCandidates(pageCandidates(page, pageUrl));
  let saved = 0;
  for (const f of pickBrandLogos(found, MAX_LOGOS)) {
    if (saved >= room) break;
    try {
      const file = brandLogoFile(f);
      if (!file) continue;
      const hash = await sha256Hex(file.bytes);
      if (hashes.has(hash)) continue;
      const path = `${clientId}/brand-${crypto.randomUUID()}.${file.ext}`;
      const { error } = await admin.storage
        .from("client-logos")
        .upload(path, file.bytes, { contentType: file.type, upsert: false });
      if (error) continue;
      const { error: rowError } = await admin.from("brand_assets").insert({
        client_id: clientId,
        kind: "logo",
        source: "website",
        bucket: "client-logos",
        path,
        bytes: file.bytes.byteLength,
        hash,
        position: count + saved,
      });
      if (rowError) {
        await admin.storage.from("client-logos").remove([path]);
        continue;
      }
      hashes.add(hash);
      saved++;
    } catch {
      // a logo that won't save is skipped; the hero shows initials
    }
  }
  return saved + count;
}

// ───────────────────────────────────────────── voice + pillars

async function voiceStep(
  admin: SupabaseClient,
  clientId: string,
  notes: ScanNotes,
  actor: string | null,
): Promise<Response> {
  const text = notes.text ?? "";
  const site = notes.sources?.website ?? "";
  if (!text.trim()) {
    const next = mergeNotes(notes, {
      steps: { voice: "failed" },
      problems: withProblems(notes, "voice", [{ part: "voice", reason: "no_text" }]),
    });
    await saveNotes(admin, clientId, { scan: next });
    return json({ status: "ok", step: "voice", found: next.found, steps: next.steps });
  }
  const ai = await groqJson({
    admin,
    fn: "scan-site",
    label: "scan-site voice",
    system: voiceSystem(),
    user: voiceUser(site, text),
    schema: VOICE_SCHEMA,
    maxTokens: 900,
    validate: (raw) => validateVoice(raw),
    clientId,
    actor,
  });
  if (!ai.ok) {
    const next = mergeNotes(notes, {
      steps: { voice: "failed" },
      problems: withProblems(notes, "voice", [{ part: "voice", reason: "ai" }]),
    });
    await saveNotes(admin, clientId, { scan: next });
    return json({ status: "ok", step: "voice", found: next.found, steps: next.steps });
  }
  const next = mergeNotes(notes, {
    steps: { voice: "done" },
    found: { pillars: ai.value.pillars.length },
    problems: withProblems(notes, "voice", []),
  });
  await saveNotes(admin, clientId, {
    voice: ai.value.voice,
    pillars: ai.value.pillars,
    scan: next,
  });
  return json({ status: "ok", step: "voice", found: next.found, steps: next.steps });
}

// ───────────────────────────────────────────── photos

async function photosStep(
  admin: SupabaseClient,
  clientId: string,
  notes: ScanNotes,
  actor: string | null,
): Promise<Response> {
  // B5: the team chose website photos only → no Instagram read (and no credits).
  const wanted = notes.sources?.photos ?? ["website", "instagram"];
  const handle = wanted.includes("instagram") ? await instagramHandle(admin, clientId) : null;
  const finish = async (patch: Partial<ScanNotes>, credits = 0) => {
    const next = mergeNotes(notes, { ...patch, credits });
    await saveNotes(admin, clientId, { scan: next });
    return json({ status: "ok", step: "photos", credits, found: next.found, steps: next.steps });
  };
  if (!handle)
    return finish({
      steps: { photos: "skipped" },
      problems: wanted.includes("instagram")
        ? withProblems(notes, "photos", [{ part: "photos", reason: "no_handle" }])
        : (notes.problems ?? []),
    });

  const gate = await creditsGate(admin, PHOTOS_FLOOR);
  if (gate) return gate;

  let body: unknown;
  try {
    body = await scrapePage("instagram", handle, null);
  } catch (e) {
    if (e instanceof FirecrawlRateLimited)
      return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30 }, 429);
    if (e instanceof FirecrawlHttpError)
      return finish({
        steps: { photos: "failed" },
        problems: withProblems(notes, "photos", [{ part: "photos", reason: "blocked" }]),
      });
    throw e;
  }
  const result = parsePage("instagram", body, 0);
  const credits = result.creditsCost;
  if (credits > 0)
    await recordUsage(admin, { kind: "scan", credits, fn: "scan-site", clientId, actor });
  if (result.kind === "error")
    return finish(
      {
        steps: { photos: "failed" },
        problems: withProblems(notes, "photos", [
          { part: "photos", reason: photosProblem(result.code) },
        ]),
      },
      credits,
    );
  // Logo fix 2: the profile picture came free with this page; kept for "Fetch logo again".
  await saveProfilePicture(admin, clientId, "instagram", result.avatar);

  const { count } = await admin
    .from("brand_assets")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId)
    .eq("kind", "photo");
  const room = Math.min(MAX_SCAN_PHOTOS, MAX_PHOTOS - (count ?? 0));
  const sources = photoSources(result.posts).slice(0, Math.max(0, room));
  let saved = 0;
  for (let i = 0; i < sources.length; i += 4) {
    const batch = await Promise.all(
      sources.slice(i, i + 4).map((url, j) => copyPhoto(admin, clientId, url, i + j)),
    );
    saved += batch.filter(Boolean).length;
  }
  return finish(
    {
      steps: { photos: saved ? "done" : "failed" },
      found: { photos: saved + (count ?? 0) },
      problems: withProblems(
        notes,
        "photos",
        saved || (count ?? 0) ? [] : [{ part: "photos", reason: "none_saved" }],
      ),
    },
    credits,
  );
}

/** One Instagram image into brand-assets/{client}/ (JPEG / WebP ≤ 300 KB as delivered). */
async function copyPhoto(
  admin: SupabaseClient,
  clientId: string,
  url: string,
  position: number,
): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !PHOTO_TYPES.test(type)) {
      await res.body?.cancel();
      return false;
    }
    // 2 Dec: the same check as website photos (no text cards, flat graphics or blanks), as a JPEG.
    const photo = await keepPhoto(new Uint8Array(await res.arrayBuffer()), type);
    if (!photo) return false;
    const { bytes } = photo;
    const path = `${clientId}/ig-${crypto.randomUUID()}.${photo.type === "image/webp" ? "webp" : "jpg"}`;
    const { error } = await admin.storage
      .from("brand-assets")
      .upload(path, bytes, { contentType: photo.type, upsert: false });
    if (error) return false;
    const { error: rowError } = await admin.from("brand_assets").insert({
      client_id: clientId,
      kind: "photo",
      source: "instagram",
      bucket: "brand-assets",
      path,
      bytes: bytes.byteLength,
      hash: photo.hash,
      position,
    });
    if (rowError) {
      await admin.storage.from("brand-assets").remove([path]);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────────────────────────── finish

async function finishStep(
  admin: SupabaseClient,
  clientId: string,
  notes: ScanNotes,
  actor: string | null,
): Promise<Response> {
  // The page text was only for the voice step.
  const scan: ScanNotes = { ...notes, finished_at: new Date().toISOString() };
  delete scan.text;
  // Nothing is confirmed yet: the team checks each part (18d). Leaving "scanning" isn't history; the
  // one event below is.
  await saveNotes(admin, clientId, {
    status: "to_check",
    source: "scan",
    starter_look: null,
    confirmed: {},
    scan,
    updated_by: actor,
  });
  const { error } = await admin.from("brand_events").insert({
    client_id: clientId,
    actor_id: actor,
    kind: "scan",
    parts: ["look", "voice", "pillars"],
  });
  if (error) console.error(`brand_events write failed (${error.code ?? "unknown"})`);
  return json({
    status: "ok",
    step: "finish",
    credits: scan.credits ?? 0,
    problems: scan.problems,
  });
}

// ───────────────────────────────────────────── website photos (B5)

/** The site's real photos into brand-assets/{client}/web-… (≤ 8, room permitting). Returns how many. */
async function saveSitePhotos(
  admin: SupabaseClient,
  clientId: string,
  markdown: string,
  pageUrl: string,
  branding: Record<string, unknown>,
  metadata: Record<string, unknown>,
): Promise<number> {
  const images = (branding.images ?? {}) as Record<string, unknown>;
  const exclude = [
    branding.logo,
    images.logo,
    images.favicon,
    images.appleTouchIcon,
    metadata.favicon,
  ].filter((u): u is string => typeof u === "string");
  const { count } = await admin
    .from("brand_assets")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId)
    .eq("kind", "photo");
  const room = Math.min(MAX_SITE_PHOTOS, MAX_PHOTOS - (count ?? 0));
  if (room <= 0) return 0;
  const found = await fetchSitePhotos(siteImageCandidates(markdown, pageUrl, exclude), room);
  let saved = 0;
  for (const [i, p] of found.entries()) {
    const path = `${clientId}/web-${crypto.randomUUID()}.${p.type === "image/webp" ? "webp" : "jpg"}`;
    const { error } = await admin.storage
      .from("brand-assets")
      .upload(path, p.bytes, { contentType: p.type, upsert: false });
    if (error) continue;
    const { error: rowError } = await admin.from("brand_assets").insert({
      client_id: clientId,
      kind: "photo",
      source: "website",
      bucket: "brand-assets",
      path,
      bytes: p.bytes.byteLength,
      hash: p.hash,
      position: i,
    });
    if (rowError) {
      await admin.storage.from("brand-assets").remove([path]);
      continue;
    }
    saved++;
  }
  return saved;
}
