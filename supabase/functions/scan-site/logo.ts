// "Fetch logo again" (logo fix, 2 Dec 2026; Brand page and Client settings): the client's homepage with a
// plain fetch (no Firecrawl, 0 credits), its icon / og / header-logo tags and the usual icon paths. Updates
// the client's mark (clients.logo_path) and adds the site's logos to the brand's logos where there's room
// (≤ 3; ones already there are skipped by their file hash). Old files are kept: posts made in Studio may
// still show them.
import { isUuid } from "../_shared/ai-logic.ts";
import { sha256Hex } from "../_shared/brand-scan-logic.ts";
import { brandLogoFile, homepageHtml, measureCandidates, saveMark } from "../_shared/logo-fetch.ts";
import {
  allCandidates,
  type Candidate,
  conventionalCandidates,
  htmlCandidates,
  pickBrandLogos,
} from "../_shared/logo-pick.ts";
import { json, type SupabaseClient } from "../_shared/server.ts";
import { domainOf } from "../_shared/site-logic.ts";
import { MAX_LOGOS } from "./scan-io.ts";

export async function fetchLogoAgain(
  admin: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
  if (!clientId) return json({ error: "bad_request" }, 400);
  const { data: client } = await admin
    .from("clients")
    .select("id, website")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return json({ error: "not_found" }, 404);
  const host = client.website ? domainOf(client.website as string) : null;
  if (!host) return json({ error: "no_website" }, 400);

  const start = `https://${host}`;
  const page = await homepageHtml(start);
  const base = page?.url ?? start;
  let origin = start;
  try {
    origin = new URL(base).origin;
  } catch {
    // keep the typed host
  }
  const favicon: Candidate = { url: `${origin}/favicon.ico`, kind: "icon", source: "icon" };
  const found = await measureCandidates(
    allCandidates(htmlCandidates(page?.html ?? "", base), conventionalCandidates(base), [favicon]),
    12,
  );

  // The mark (avatar).
  const markPath = await saveMark(admin, found, `${clientId}/logo-${Date.now()}`);
  if (markPath) {
    const { error } = await admin
      .from("clients")
      .update({ logo_path: markPath })
      .eq("id", clientId);
    if (error) throw new Error(`logo update failed (${error.code})`);
  }

  // Brand logos (Brand page, Studio), where there's room.
  const { data: known } = await admin
    .from("brand_assets")
    .select("hash")
    .eq("client_id", clientId)
    .eq("kind", "logo");
  const hashes = new Set((known ?? []).map((k) => k.hash as string));
  let room = MAX_LOGOS - (known?.length ?? 0);
  let added = 0;
  for (const f of pickBrandLogos(found, MAX_LOGOS)) {
    if (room <= 0) break;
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
      position: (known?.length ?? 0) + added,
    });
    if (rowError) {
      await admin.storage.from("client-logos").remove([path]);
      continue;
    }
    hashes.add(hash);
    added++;
    room--;
  }

  console.log(
    JSON.stringify({
      fn: "scan-site",
      mode: "logo",
      page: !!page,
      candidates: found.map((f) => `${f.source}:${f.type}:${f.width}x${f.height}`),
      mark: !!markPath,
      added,
    }),
  );
  return json({
    status: markPath || added ? "ok" : "not_found",
    mark: !!markPath,
    logos: added,
    full: room <= 0 && !added,
    credits: 0,
  });
}
