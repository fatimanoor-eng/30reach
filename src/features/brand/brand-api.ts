// Brand data (B1; scan B2): the brand row (read; written only through save_brand), its photos and logos.
// SQL: supabase/migrations/*_brand.sql. Team only on the server.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { fontFileType, MAX_FONT_BYTES } from "./bento-rules";
import { CREDITS_QUERY_KEY } from "../../lib/useCredits";
import { uploadLogo } from "../clients/clients-api";
import { compressImage, imageExtension } from "../ideas/compress-image";
import type {
  Brand,
  BrandEvent,
  BrandFonts,
  BrandPart,
  Pillar,
  PhotoSource,
  ScanFound,
  ScanNotes,
  ScanProblem,
  ScanStep,
  StarterLookId,
  Swatch,
  Voice,
} from "./brand-rules";

export const brandKey = (clientId: string | undefined) => ["brand", clientId] as const;
export const assetsKey = (clientId: string | undefined) => ["brand_assets", clientId] as const;
export const historyKey = (clientId: string | undefined) => ["brand_events", clientId] as const;

const BRAND_COLUMNS =
  "client_id, status, source, starter_look, palette, fonts, voice, pillars, confirmed, scan, pending, updated_at";

/** The client's brand, or null when it hasn't been started (18a). */
export function useBrand(clientId: string | undefined) {
  return useQuery({
    queryKey: brandKey(clientId),
    enabled: !!clientId,
    queryFn: async (): Promise<Brand | null> => {
      const { data, error } = await supabase
        .from("brands")
        .select(BRAND_COLUMNS)
        .eq("client_id", clientId!)
        .maybeSingle();
      if (error) throw error;
      return (data as Brand | null) ?? null;
    },
  });
}

export type SaveBrandInput =
  | { part: "look"; value: { palette: Swatch[]; fonts: BrandFonts }; starter?: StarterLookId }
  | { part: "voice"; value: Voice }
  | { part: "pillars"; value: Pillar[] }
  | { part: "rules" };

/** A refusal from save_brand ("bad_look", "not_team"…). */
export class BrandError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "BrandError";
  }
}

/** Save one part (and confirm it as you, now). The saved row replaces the cached one. */
export function useSaveBrand(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveBrandInput): Promise<Brand> => {
      const { data, error } = await supabase.rpc("save_brand", {
        p_client: clientId!,
        p_part: input.part satisfies BrandPart,
        p_value: "value" in input ? input.value : null,
        p_starter: input.part === "look" ? (input.starter ?? null) : null,
      });
      if (error) throw new BrandError(error.message?.match(/^[a-z_]+$/)?.[0] ?? "save_failed");
      return data as Brand;
    },
    onSuccess: (row) => queryClient.setQueryData(brandKey(clientId), row),
  });
}

// ───────────────────────────────────────────── photos and logos

export type BrandAsset = {
  id: string;
  /** screenshot (2 Dec): the homepage as the scan saw it ("Their website"), one per client. */
  kind: "photo" | "logo" | "screenshot" | "scene" | "font";
  source: "upload" | "website" | "instagram" | "ai";
  bucket: "brand-assets" | "client-logos";
  path: string;
  width: number | null;
  height: number | null;
  alt: string | null;
  created_at: string;
};

export const MAX_PHOTOS = 24;
export const MAX_LOGOS = 3;

export function useBrandAssets(clientId: string | undefined) {
  return useQuery({
    queryKey: assetsKey(clientId),
    enabled: !!clientId,
    queryFn: async (): Promise<BrandAsset[]> => {
      const { data, error } = await supabase
        .from("brand_assets")
        .select("id, kind, source, bucket, path, width, height, alt, created_at")
        .eq("client_id", clientId!)
        .order("position")
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as BrandAsset[];
    },
  });
}

/** Signed URLs (an hour) for these assets, one request per bucket; path → URL. */
export function useAssetUrls(assets: readonly BrandAsset[] | undefined) {
  const paths = (assets ?? []).map((a) => `${a.bucket}:${a.path}`).sort();
  return useQuery({
    queryKey: ["brand_asset_urls", paths],
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const out = new Map<string, string>();
      for (const bucket of ["brand-assets", "client-logos"] as const) {
        const list = (assets ?? []).filter((a) => a.bucket === bucket).map((a) => a.path);
        if (!list.length) continue;
        const { data, error } = await supabase.storage.from(bucket).createSignedUrls(list, 3600);
        if (error) throw error;
        for (const row of data ?? [])
          if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
      }
      return out;
    },
  });
}

/**
 * Upload a photo (compressed to ≤ 1600 px, ~200 KB: rule 8) or a logo (client-logos, ≤ 200 KB), then
 * record it. If recording fails (e.g. the 24-photo limit), the file is removed again.
 */
export function useAddAsset(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, file }: { kind: "photo" | "logo"; file: File }) => {
      let bucket: BrandAsset["bucket"];
      let path: string;
      let size: { width: number | null; height: number | null; bytes: number };
      if (kind === "photo") {
        const compressed = await compressImage(file);
        bucket = "brand-assets";
        path = `${clientId}/${crypto.randomUUID()}.${imageExtension(compressed.blob.type)}`;
        const { error } = await supabase.storage
          .from(bucket)
          .upload(path, compressed.blob, { contentType: compressed.blob.type, upsert: false });
        if (error) throw error;
        size = {
          width: compressed.width,
          height: compressed.height,
          bytes: compressed.blob.size,
        };
      } else {
        bucket = "client-logos";
        path = await uploadLogo(clientId!, file);
        size = { width: null, height: null, bytes: file.size };
      }
      const { error } = await supabase.from("brand_assets").insert({
        client_id: clientId,
        kind,
        bucket,
        path,
        width: size.width,
        height: size.height,
        bytes: size.bytes,
      });
      if (error) {
        await supabase.storage.from(bucket).remove([path]);
        throw new BrandError(error.message?.match(/^too_many_[a-z]+$/)?.[0] ?? "upload_failed");
      }
      // Design with Blip: the composer selects a photo it just uploaded.
      return { bucket, path };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: assetsKey(clientId) }),
  });
}

/**
 * 18j (4 Dec): upload their own font file (.woff2 / .woff / .ttf / .otf, ≤ 1 MB) to brand-assets and record it
 * (kind font, ≤ 4 per client). Returns its path, for the brand's font `file`.
 */
export async function uploadFont(clientId: string, file: File): Promise<string> {
  const kind = fontFileType(file.name);
  if (!kind) throw new BrandError("bad_font");
  if (file.size > MAX_FONT_BYTES) throw new BrandError("font_too_big");
  const path = `${clientId}/fonts/${crypto.randomUUID()}.${kind.ext}`;
  const { error } = await supabase.storage
    .from("brand-assets")
    .upload(path, file, { contentType: kind.type, upsert: false });
  if (error) throw new BrandError("upload_failed");
  const { error: rowError } = await supabase.from("brand_assets").insert({
    client_id: clientId,
    kind: "font",
    bucket: "brand-assets",
    path,
    bytes: file.size,
  });
  if (rowError) {
    await supabase.storage.from("brand-assets").remove([path]);
    throw new BrandError(rowError.message?.match(/^too_many_[a-z]+$/)?.[0] ?? "upload_failed");
  }
  return path;
}

/** Remove the file first, then its row (a leftover row would show a broken image). */
export function useRemoveAsset(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (asset: BrandAsset) => {
      const { error: storageError } = await supabase.storage
        .from(asset.bucket)
        .remove([asset.path]);
      if (storageError) throw storageError;
      const { error } = await supabase.from("brand_assets").delete().eq("id", asset.id);
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: assetsKey(clientId) }),
  });
}

// ───────────────────────────────────────────── Find the brand (B2)

export type ScanStepResult =
  | {
      kind: "ok";
      step: ScanStep;
      credits: number;
      found: ScanFound;
      steps: ScanNotes["steps"];
      problems?: ScanProblem[];
      /** Scan again: how many changes are waiting (finish), or found so far. */
      changes?: number;
    }
  | { kind: "unreadable"; credits: number }
  | { kind: "busy" }
  | { kind: "no_website" }
  | { kind: "not_scanning" }
  | { kind: "changes_waiting" }
  | { kind: "not_set_up" }
  | { kind: "low_credits"; remaining: number }
  | { kind: "rate_limited"; retryAfter: number }
  | { kind: "failed" };

/** One step of the scan (scan-site, mode brand). Never throws: every outcome is a result. */
export async function runScanStep(
  clientId: string,
  step: ScanStep,
  again = false,
  /** B5: sent with the site step (the scan remembers it for the photos step). */
  photos?: PhotoSource[],
): Promise<ScanStepResult> {
  const res = await callFunction<{
    status: "ok" | "unreadable";
    step: ScanStep;
    credits?: number;
    found?: ScanFound;
    steps?: ScanNotes["steps"];
    problems?: ScanProblem[];
    changes?: number;
  }>("scan-site", {
    mode: "brand",
    clientId,
    step,
    ...(again ? { rescan: true } : {}),
    ...(step === "site" && photos ? { photos } : {}),
  });
  if (res.ok)
    return res.data.status === "unreadable"
      ? { kind: "unreadable", credits: res.data.credits ?? 0 }
      : {
          kind: "ok",
          step,
          credits: res.data.credits ?? 0,
          found: res.data.found ?? {},
          steps: res.data.steps ?? {},
          problems: res.data.problems,
          changes: res.data.changes,
        };
  const error = res.data?.error;
  if (res.status === 409 && error === "low_credits")
    return { kind: "low_credits", remaining: Number(res.data?.remaining) || 0 };
  if (res.status === 409 && error === "busy") return { kind: "busy" };
  if (res.status === 409 && error === "not_scanning") return { kind: "not_scanning" };
  if (res.status === 409 && error === "changes_waiting") return { kind: "changes_waiting" };
  if (res.status === 409 && error === "not_set_up") return { kind: "not_set_up" };
  if (res.status === 400 && error === "no_website") return { kind: "no_website" };
  if (res.status === 429)
    return { kind: "rate_limited", retryAfter: Number(res.data?.retryAfter) || 30 };
  return { kind: "failed" };
}

/** Plain words for a step that didn't work (18b / 18g). */
export function scanErrorText(r: ScanStepResult, site: string): string {
  switch (r.kind) {
    case "unreadable":
      return `Blip couldn’t read ${site}. Check the website in Client settings, or start with a simple look.`;
    case "busy":
      return "Someone else is finding this brand right now.";
    case "no_website":
      return "Add their website in Client settings first.";
    case "not_scanning":
      return "This scan already finished. Reload to see the brand.";
    case "changes_waiting":
      return "Changes from the last scan are waiting. Pick what to use first.";
    case "not_set_up":
      return "Set up the brand first.";
    case "low_credits":
      return `Only ${r.remaining} Firecrawl credits left this month, so Blip can’t scan now.`;
    case "rate_limited":
      return "Firecrawl is busy. Try again in a minute.";
    default:
      return "Something went wrong. Try again.";
  }
}

/** 18g "Try Instagram again" / "Try again": the photos step alone, for a scanned brand (2 credits). */
export function useRetryPhotos(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const r = await runScanStep(clientId!, "photos");
      if (r.kind !== "ok") throw r;
      return r;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: brandKey(clientId) });
      void queryClient.invalidateQueries({ queryKey: assetsKey(clientId) });
      void queryClient.invalidateQueries({ queryKey: CREDITS_QUERY_KEY });
    },
  });
}

// ───────────────────────────────────────────── Scan again (B3) and history

/** 18h: use the chosen changes (ids), keep the rest. An empty list = Keep everything. */
export function useApplyChanges(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (use: string[]) => {
      const res = await callFunction<{ applied: string[]; kept: string[] }>("scan-site", {
        mode: "brand",
        rescan: true,
        clientId,
        step: "apply",
        use,
      });
      if (!res.ok) throw new BrandError(String(res.data?.error ?? "apply_failed"));
      return res.data;
    },
    onSettled: () => {
      for (const key of [brandKey(clientId), assetsKey(clientId), historyKey(clientId)])
        void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

/** A re-scan that stopped part way: drop it (its files go too). */
export function useDiscardRescan(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await callFunction("scan-site", {
        mode: "brand",
        rescan: true,
        clientId,
        step: "discard",
      });
      if (!res.ok) throw new BrandError(String(res.data?.error ?? "discard_failed"));
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: brandKey(clientId) }),
  });
}

/** The brand history, newest first (the last 200 are kept). */
export function useBrandHistory(clientId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: historyKey(clientId),
    enabled: !!clientId && enabled,
    queryFn: async (): Promise<BrandEvent[]> => {
      const { data, error } = await supabase
        .from("brand_events")
        .select("id, kind, parts, detail, created_at, actor:profiles(full_name)")
        .eq("client_id", clientId!)
        .order("id", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as BrandEvent[];
    },
  });
}
