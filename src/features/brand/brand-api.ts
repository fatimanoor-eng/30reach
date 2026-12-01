// Brand data (B1): the brand row (read; written only through save_brand), its photos and logos.
// SQL: supabase/migrations/*_brand.sql. Team only on the server.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { uploadLogo } from "../clients/clients-api";
import { compressImage, imageExtension } from "../ideas/compress-image";
import type {
  Brand,
  BrandFonts,
  BrandPart,
  Pillar,
  StarterLookId,
  Swatch,
  Voice,
} from "./brand-rules";

export const brandKey = (clientId: string | undefined) => ["brand", clientId] as const;
export const assetsKey = (clientId: string | undefined) => ["brand_assets", clientId] as const;

const BRAND_COLUMNS =
  "client_id, status, source, starter_look, palette, fonts, voice, pillars, confirmed, updated_at";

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
  kind: "photo" | "logo";
  source: "upload" | "website" | "instagram";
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
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: assetsKey(clientId) }),
  });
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
