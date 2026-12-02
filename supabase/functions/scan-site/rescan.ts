// scan-site, mode "brand" + rescan: true (B3, Figma 18h): "Scan again". Team only (checked in index.ts).
// The same reads as the first scan (website 1 credit, Instagram 2), but nothing is overwritten: each
// difference waits in brands.pending as a change for Keep / Use new. New files (a logo, photos) wait in
// storage under {client}/pending-… and are removed again if they're kept out.
//
// POST { mode: "brand", rescan: true, clientId, step: "site" | "voice" | "photos" | "finish" }
//   site    claims Scan again; reads the site → logo (by file hash), each colour, fonts (by the site's own
//           names), keeps the page text and its fingerprint for "voice".
//   voice   only when the site's words changed (fingerprint): Groq → voice and pillars if they differ.
//   photos  their Instagram → photos we don't have yet (by file hash; older rows get their hash now).
//   finish  nothing changed → the scan is noted (history: "scanned again, nothing changed"), pending cleared;
//           else pending waits for 18h.   200 { status: "ok", step, changes }
// POST { …, step: "apply", use: [change ids] }   uses the chosen changes, removes the rest, confirms the parts
//           it touched (you, now), one apply_changes history event.   200 { status: "ok", applied, kept }
// POST { …, step: "discard" }   a re-scan that stopped part way: its files and notes go.
//   409 { error: "busy" | "changes_waiting" | "not_set_up" | "nothing_pending" } · others as brand.ts

import { brandLogoFile, measureCandidates } from "../_shared/logo-fetch.ts";
import { pageCandidates, pickBrandLogos } from "../_shared/logo-pick.ts";
import {
  applyColours,
  changeLabel,
  colourChanges,
  fontsChange,
  mergeNotes,
  MAX_SCAN_PHOTOS,
  newPhotos,
  paletteFromBranding,
  partsOf,
  type Pending,
  type PendingChange,
  type PendingPhoto,
  pendingFiles,
  photoChoice,
  type PhotoSource,
  MAX_SITE_PHOTOS,
  siteImageCandidates,
  photoSources,
  photosProblem,
  PHOTOS_FLOOR,
  pillarsChange,
  SCAN_FLOOR,
  SCAN_TEXT_MAX,
  type ScanFont,
  type ScanNotes,
  sha256Hex,
  siteFonts,
  type Swatch,
  textFingerprint,
  validateVoice,
  voiceChange,
  voiceSystem,
  voiceUser,
  VOICE_SCHEMA,
} from "../_shared/brand-scan-logic.ts";
import { groqJson } from "../_shared/ai-server.ts";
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

type Row = {
  status: string;
  palette: Swatch[];
  fonts: { heading?: ScanFont; body?: ScanFont };
  voice: { description?: string };
  pillars: { id: string; name: string; description: string }[];
  confirmed: Record<string, unknown>;
  scan: ScanNotes | null;
  pending: Pending | null;
};

type Asset = { id: string; bucket: string; path: string; hash: string | null; position: number };

export async function rescan(
  admin: SupabaseClient,
  clientId: string,
  website: string | null,
  step: string,
  body: Record<string, unknown>,
  actor: string | null,
): Promise<Response> {
  if (step === "site") return siteStep(admin, clientId, website, photoChoice(body.photos), actor);
  const { data: brand } = await admin
    .from("brands")
    .select("status, palette, fonts, voice, pillars, confirmed, scan, pending")
    .eq("client_id", clientId)
    .maybeSingle<Row>();
  if (!brand?.pending) return json({ error: "nothing_pending" }, 409);
  if (step === "discard") return discard(admin, clientId, brand.pending);
  if (step === "apply") {
    if (!brand.pending.finished_at) return json({ error: "nothing_pending" }, 409);
    const use = Array.isArray(body.use) ? body.use.filter((x) => typeof x === "string") : [];
    return apply(admin, clientId, brand, use as string[], actor);
  }
  if (brand.pending.finished_at) return json({ error: "changes_waiting" }, 409);
  if (step === "voice") return voiceStep(admin, clientId, brand, actor);
  if (step === "photos") return photosStep(admin, clientId, brand.pending, actor);
  return finishStep(admin, clientId, brand, actor);
}

const savePending = (admin: SupabaseClient, clientId: string, pending: Pending | null) =>
  saveNotes(admin, clientId, { pending });

const reply = (step: string, p: Pending, credits = 0) =>
  json({
    status: "ok",
    step,
    credits,
    steps: p.steps,
    changes: p.changes?.length ?? 0,
    found: {},
  });

/** This client's logos or photos, with their hashes (older rows get theirs now, from storage). */
async function knownAssets(
  admin: SupabaseClient,
  clientId: string,
  kind: "logo" | "photo",
): Promise<Asset[]> {
  const { data } = await admin
    .from("brand_assets")
    .select("id, bucket, path, hash, position")
    .eq("client_id", clientId)
    .eq("kind", kind)
    .order("position")
    .order("created_at");
  const rows = (data ?? []) as Asset[];
  for (const a of rows) {
    if (a.hash) continue;
    try {
      const { data: file } = await admin.storage.from(a.bucket).download(a.path);
      if (!file) continue;
      a.hash = await sha256Hex(new Uint8Array(await file.arrayBuffer()));
      await admin.from("brand_assets").update({ hash: a.hash }).eq("id", a.id);
    } catch {
      // no hash: this file can't be matched, so a copy of it may show as new
    }
  }
  return rows;
}

/** An image as delivered, if it's one of `types` and small enough. */
async function download(
  url: string,
  types: (type: string) => boolean,
  max: number,
): Promise<{ bytes: Uint8Array; type: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !types(type)) {
      await res.body?.cancel();
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength > max ? null : { bytes, type };
  } catch {
    return null;
  }
}

// ───────────────────────────────────────────── site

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
  const gate = await creditsGate(admin, instagram && photos.includes("instagram") ? SCAN_FLOOR : 2);
  if (gate) return gate;

  const { data: claimed, error } = await admin.rpc("claim_brand_rescan", {
    p_client: clientId,
    p_actor: actor,
    p_sources: { website: host, instagram, photos },
  });
  if (error) throw new Error(`claim_brand_rescan failed (${error.code})`);
  if (!claimed) {
    const { data: b } = await admin
      .from("brands")
      .select("status, pending")
      .eq("client_id", clientId)
      .maybeSingle<{ status: string; pending: Pending | null }>();
    if (!b || !["to_check", "ready"].includes(b.status)) return json({ error: "not_set_up" }, 409);
    return json({ error: b.pending?.finished_at ? "changes_waiting" : "busy" }, 409);
  }
  let pending = claimed as Pending;

  const { data: brand } = await admin
    .from("brands")
    .select("palette, fonts, scan")
    .eq("client_id", clientId)
    .single<Pick<Row, "palette" | "fonts" | "scan">>();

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
  if (page)
    await recordUsage(admin, {
      kind: "scan",
      credits: page.credits,
      fn: "scan-site",
      clientId,
      actor,
    });
  if (!page || (page.statusCode && page.statusCode >= 400)) {
    // The saved brand stays exactly as it was.
    await savePending(admin, clientId, null);
    return json({ status: "unreadable", step: "site", credits: page?.credits ?? 0 });
  }

  // "Their website" is a dated reference, not part of the brand: a new scan just updates it.
  await saveScreenshot(admin, clientId, page.screenshot);
  const branding = page.branding ?? {};
  const palette = paletteFromBranding(branding.colors as Record<string, unknown> | undefined);
  const raw = siteFonts(branding);
  const fonts = {
    heading: await resolveFont(raw.heading, "heading"),
    body: await resolveFont(raw.body, "body"),
  };
  const changes: PendingChange[] = [];

  // Logo: the site's main logo (logo fix, 2 Dec: picked from every source on the page), compared by its file.
  const main = pickBrandLogos(
    await measureCandidates(pageCandidates(page, `https://${host}`)),
    1,
  )[0];
  const file = main ? brandLogoFile(main) : null;
  if (file) {
    const hash = await sha256Hex(file.bytes);
    const logos = await knownAssets(admin, clientId, "logo");
    if (!logos.some((l) => l.hash === hash)) {
      const path = `${clientId}/pending-logo-${crypto.randomUUID()}.${file.ext}`;
      const { error: up } = await admin.storage
        .from("client-logos")
        .upload(path, file.bytes, { contentType: file.type, upsert: false });
      if (!up)
        changes.push({
          id: "logo",
          old: logos[0] ? { bucket: logos[0].bucket, path: logos[0].path } : null,
          path,
          hash,
          bytes: file.bytes.byteLength,
        });
    }
  }
  changes.push(...colourChanges(brand?.palette ?? [], palette));
  // B5: the site's photos we don't have yet (0 credits), waiting like everything else.
  if (photos.includes("website")) {
    const images = (branding.images ?? {}) as Record<string, unknown>;
    const exclude = [branding.logo, images.logo, images.favicon, images.appleTouchIcon].filter(
      (u): u is string => typeof u === "string",
    );
    const known = await knownAssets(admin, clientId, "photo");
    const room = Math.min(MAX_SITE_PHOTOS, MAX_PHOTOS - known.length);
    const found =
      room > 0
        ? await fetchSitePhotos(siteImageCandidates(page.markdown, `https://${host}`, exclude), 16)
        : [];
    const knownHashes = new Set(known.map((k) => k.hash).filter((h): h is string => !!h));
    const items: PendingPhoto[] = [];
    for (const photo of newPhotos(found, knownHashes).slice(0, Math.max(0, room))) {
      const ext = photo.type === "image/webp" ? "webp" : "jpg";
      const path = `${clientId}/pending-web-${crypto.randomUUID()}.${ext}`;
      const { error: up } = await admin.storage
        .from("brand-assets")
        .upload(path, photo.bytes, { contentType: photo.type, upsert: false });
      if (!up)
        items.push({
          path,
          hash: photo.hash,
          bytes: photo.bytes.byteLength,
          type: photo.type,
          source: "website",
        });
    }
    if (items.length) changes.push({ id: "photos", items });
  }
  const fontChange = fontsChange(brand?.fonts ?? {}, fonts, brand?.scan?.site_fonts, raw);
  if (fontChange) changes.push(fontChange);

  const meta = page.metadata;
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  const text = sitePage({
    title: s(meta.title),
    description: s(meta.description),
    markdown: page.markdown,
  }).slice(0, SCAN_TEXT_MAX);
  pending = {
    ...pending,
    steps: { ...pending.steps, site: "done" },
    credits: (pending.credits ?? 0) + page.credits,
    changes,
    text,
    text_hash: await textFingerprint(text),
    site_fonts: raw,
  };
  await savePending(admin, clientId, pending);
  return reply("site", pending, page.credits);
}

// ───────────────────────────────────────────── voice

async function voiceStep(
  admin: SupabaseClient,
  clientId: string,
  brand: Row,
  actor: string | null,
): Promise<Response> {
  const p = brand.pending!;
  const done = async (steps: Pending["steps"], add: PendingChange[] = []) => {
    const next: Pending = {
      ...p,
      steps: { ...p.steps, ...steps },
      changes: [...(p.changes ?? []).filter((c) => c.id !== "voice" && c.id !== "pillars"), ...add],
    };
    delete next.text;
    await savePending(admin, clientId, next);
    return reply("voice", next);
  };
  // The same words as last time: the voice is still right (no Groq call).
  if (!p.text?.trim() || (p.text_hash && p.text_hash === brand.scan?.text_hash))
    return done({ voice: "same" });
  const ai = await groqJson({
    admin,
    fn: "scan-site",
    label: "scan-site voice (again)",
    system: voiceSystem(),
    user: voiceUser(p.sources?.website ?? "", p.text),
    schema: VOICE_SCHEMA,
    maxTokens: 900,
    validate: (raw) => validateVoice(raw),
    clientId,
    actor,
  });
  if (!ai.ok) return done({ voice: "failed" });
  const add = [
    voiceChange(brand.voice ?? {}, ai.value.voice),
    pillarsChange(brand.pillars ?? [], ai.value.pillars),
  ].filter((c): c is PendingChange => !!c);
  return done({ voice: "done" }, add);
}

// ───────────────────────────────────────────── photos

async function photosStep(
  admin: SupabaseClient,
  clientId: string,
  p: Pending,
  actor: string | null,
): Promise<Response> {
  const done = async (patch: Partial<Pending>, credits = 0) => {
    const next: Pending = {
      ...p,
      ...patch,
      steps: { ...p.steps, ...patch.steps },
      credits: (p.credits ?? 0) + credits,
    };
    await savePending(admin, clientId, next);
    return reply("photos", next, credits);
  };
  const wanted = p.sources?.photos ?? ["website", "instagram"];
  const handle = wanted.includes("instagram") ? await instagramHandle(admin, clientId) : null;
  if (!handle) return done({ steps: { photos: "skipped" } });
  const gate = await creditsGate(admin, PHOTOS_FLOOR);
  if (gate) return gate;

  let body: unknown;
  try {
    body = await scrapePage("instagram", handle, null);
  } catch (e) {
    if (e instanceof FirecrawlRateLimited)
      return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30 }, 429);
    if (e instanceof FirecrawlHttpError)
      return done({
        steps: { photos: "failed" },
        problems: [{ part: "photos", reason: "blocked" }],
      });
    throw e;
  }
  const result = parsePage("instagram", body, 0);
  const credits = result.creditsCost;
  if (credits > 0)
    await recordUsage(admin, { kind: "scan", credits, fn: "scan-site", clientId, actor });
  if (result.kind === "error")
    return done(
      {
        steps: { photos: "failed" },
        problems: [{ part: "photos", reason: photosProblem(result.code) }],
      },
      credits,
    );
  // Logo fix 2: the profile picture came free with this page; kept for "Fetch logo again".
  await saveProfilePicture(admin, clientId, "instagram", result.avatar);

  const known = await knownAssets(admin, clientId, "photo");
  // Website photos found by the site step wait in the same "photos" change: they take room too.
  const fromSite = (p.changes ?? []).find((c) => c.id === "photos");
  const siteItems = fromSite && fromSite.id === "photos" ? fromSite.items : [];
  const room = MAX_PHOTOS - known.length - siteItems.length;
  const found: { hash: string; bytes: Uint8Array; type: string }[] = [];
  for (const url of photoSources(result.posts, MAX_SCAN_PHOTOS)) {
    // 2 Dec: checked and re-encoded like the first scan's, so the hashes match.
    const file = await download(url, (t) => /^image\/(jpeg|png|webp)$/.test(t), 4_000_000);
    const photo = file ? await keepPhoto(file.bytes, file.type) : null;
    if (photo) found.push(photo);
  }
  const knownHashes = new Set(
    [...known.map((k) => k.hash), ...siteItems.map((x) => x.hash)].filter((h): h is string => !!h),
  );
  // Never offer more than there's room for (24 photos per client).
  const fresh = newPhotos(found, knownHashes).slice(0, Math.max(0, room));
  const items: PendingPhoto[] = [];
  for (const photo of fresh) {
    const ext = photo.type === "image/webp" ? "webp" : "jpg";
    const path = `${clientId}/pending-ig-${crypto.randomUUID()}.${ext}`;
    const { error } = await admin.storage
      .from("brand-assets")
      .upload(path, photo.bytes, { contentType: photo.type, upsert: false });
    if (!error)
      items.push({
        path,
        hash: photo.hash,
        bytes: photo.bytes.byteLength,
        type: photo.type,
        source: "instagram",
      });
  }
  return done(
    {
      steps: { photos: "done" },
      changes: [
        ...(p.changes ?? []).filter((c) => c.id !== "photos"),
        ...(items.length || siteItems.length
          ? [{ id: "photos" as const, items: [...siteItems, ...items] }]
          : []),
      ],
    },
    credits,
  );
}

// ───────────────────────────────────────────── finish

/** The brand's scan notes after Scan again: what the next one compares with. */
function nextScanNotes(brand: Row, p: Pending, at: string): ScanNotes {
  return mergeNotes(brand.scan ?? {}, {
    finished_at: at,
    sources: p.sources,
    credits: p.credits ?? 0,
    ...(p.text_hash ? { text_hash: p.text_hash } : {}),
    ...(p.site_fonts ? { site_fonts: p.site_fonts } : {}),
  });
}

async function finishStep(
  admin: SupabaseClient,
  clientId: string,
  brand: Row,
  actor: string | null,
): Promise<Response> {
  const p = brand.pending!;
  const now = new Date().toISOString();
  const changes = p.changes ?? [];
  if (!changes.length) {
    // Nothing changed: note the scan, clear pending. (pending → null isn't history; this event is.)
    await saveNotes(admin, clientId, { pending: null, scan: nextScanNotes(brand, p, now) });
    await logEvent(admin, clientId, actor, "scan", [], {
      again: true,
      changes: 0,
      credits: p.credits ?? 0,
    });
    return json({ status: "ok", step: "finish", changes: 0, credits: p.credits ?? 0 });
  }
  const next: Pending = { ...p, finished_at: now };
  delete next.text;
  await savePending(admin, clientId, next);
  return json({ status: "ok", step: "finish", changes: changes.length, credits: p.credits ?? 0 });
}

async function logEvent(
  admin: SupabaseClient,
  clientId: string,
  actor: string | null,
  kind: "scan" | "apply_changes",
  parts: string[],
  detail: Record<string, unknown>,
) {
  const { error } = await admin
    .from("brand_events")
    .insert({ client_id: clientId, actor_id: actor, kind, parts, detail });
  if (error) console.error(`brand_events write failed (${error.code ?? "unknown"})`);
}

async function removeFiles(admin: SupabaseClient, files: { bucket: string; path: string }[]) {
  for (const bucket of new Set(files.map((f) => f.bucket))) {
    const paths = files.filter((f) => f.bucket === bucket).map((f) => f.path);
    if (paths.length) await admin.storage.from(bucket).remove(paths);
  }
}

// ───────────────────────────────────────────── apply / keep / discard

async function apply(
  admin: SupabaseClient,
  clientId: string,
  brand: Row,
  use: string[],
  actor: string | null,
): Promise<Response> {
  const p = brand.pending!;
  const changes = p.changes ?? [];
  const chosen = changes.filter((c) => use.includes(c.id));
  const kept = changes.filter((c) => !use.includes(c.id));
  const now = new Date().toISOString();

  // Files first: the new logo / photos become brand assets; the ones kept out are removed.
  const unused = pendingFiles(kept);
  for (const c of chosen) {
    if (c.id === "logo") {
      // The new logo goes first; it replaces the one shown beside it in 18h when there's no room.
      const logos = await knownAssets(admin, clientId, "logo");
      const replaced = c.old ? logos.find((l) => l.path === c.old!.path) : undefined;
      if (replaced && logos.length >= MAX_LOGOS) {
        await admin.from("brand_assets").delete().eq("id", replaced.id);
        unused.push({ bucket: replaced.bucket, path: replaced.path });
      }
      const first = Math.min(0, ...logos.map((l) => l.position));
      const { error } = await admin.from("brand_assets").insert({
        client_id: clientId,
        kind: "logo",
        source: "website",
        bucket: "client-logos",
        path: c.path,
        bytes: c.bytes,
        hash: c.hash,
        position: first - 1,
      });
      if (error) unused.push({ bucket: "client-logos", path: c.path });
    }
    if (c.id === "photos") {
      const { count } = await admin
        .from("brand_assets")
        .select("id", { count: "exact", head: true })
        .eq("client_id", clientId)
        .eq("kind", "photo");
      const room = Math.max(0, MAX_PHOTOS - (count ?? 0));
      c.items.slice(room).forEach((x) => unused.push({ bucket: "brand-assets", path: x.path }));
      const rows = c.items.slice(0, room).map((x, i) => ({
        client_id: clientId,
        kind: "photo",
        source: x.source ?? "instagram",
        bucket: "brand-assets",
        path: x.path,
        bytes: x.bytes,
        hash: x.hash,
        position: -(i + 1),
      }));
      if (rows.length) {
        const { error } = await admin.from("brand_assets").insert(rows);
        if (error) rows.forEach((r) => unused.push({ bucket: "brand-assets", path: r.path }));
      }
    }
  }
  await removeFiles(admin, unused);

  // Then the brand: chosen parts replaced and confirmed by you; pending cleared.
  const mark = { by: actor, at: now };
  const parts = partsOf(chosen);
  const confirmed = { ...brand.confirmed, ...Object.fromEntries(parts.map((x) => [x, mark])) };
  const fonts = chosen.find((c) => c.id === "fonts");
  const voice = chosen.find((c) => c.id === "voice");
  const pillars = chosen.find((c) => c.id === "pillars");
  const photosUsed = chosen.some((c) => c.id === "photos");
  const scan = nextScanNotes(brand, p, p.finished_at ?? now);
  if (photosUsed) scan.problems = (scan.problems ?? []).filter((x) => x.part !== "photos");
  await saveNotes(admin, clientId, {
    palette: applyColours(brand.palette ?? [], chosen),
    ...(fonts && fonts.id === "fonts" ? { fonts: fonts.new } : {}),
    ...(voice && voice.id === "voice" ? { voice: voice.new } : {}),
    ...(pillars && pillars.id === "pillars" ? { pillars: pillars.new } : {}),
    confirmed,
    status: "look" in confirmed && "voice" in confirmed ? "ready" : "to_check",
    scan,
    pending: null,
    updated_by: actor,
  });
  const applied = chosen.map(changeLabel);
  const keptLabels = kept.map(changeLabel);
  await logEvent(admin, clientId, actor, "apply_changes", parts, {
    applied,
    kept: keptLabels,
    credits: p.credits ?? 0,
  });
  return json({ status: "ok", step: "apply", applied, kept: keptLabels });
}

async function discard(admin: SupabaseClient, clientId: string, p: Pending): Promise<Response> {
  await removeFiles(admin, pendingFiles(p.changes ?? []));
  await savePending(admin, clientId, null);
  return json({ status: "ok", step: "discard" });
}
