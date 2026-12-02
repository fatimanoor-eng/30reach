// Design DNA (2 Dec 2026, item 6): the brand's richer design profile (brands.design_dna), written by
// scan-site `mode: "dna"` (free: a plain fetch of the homepage's CSS + one Groq call). The browser sends the
// top of the stored homepage screenshot, cropped here (Deno can't decode images without an image library).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { loadBitmap } from "./look-canvas";

export type DesignDna = {
  summary: string;
  type: {
    scale: {
      role: string;
      size: number;
      weight: number;
      case: "upper" | "title" | "sentence" | "lower";
      tracking: string;
    }[];
    hierarchy: string;
  };
  spacing: { base: number; rhythm: string };
  radii: { small: number; large: number; style: string };
  composition: string[];
  do: string[];
  dont: string[];
  imageStyle: { recipe: string; lighting: string; subjects: string; treatment: string };
  from: { screenshot: boolean; css: boolean };
  madeAt: string;
};

export const dnaKey = (clientId: string | undefined) => ["design_dna", clientId] as const;

/**
 * The brand's Design DNA, or null (not written yet). Read on its own, so the Brand page still loads if the
 * column isn't there yet (before the migration): an error reads as "not written".
 */
export function useDesignDna(clientId: string | undefined) {
  return useQuery({
    queryKey: dnaKey(clientId),
    enabled: !!clientId,
    queryFn: async (): Promise<DesignDna | null> => {
      const { data, error } = await supabase
        .from("brands")
        .select("design_dna")
        .eq("client_id", clientId!)
        .maybeSingle();
      if (error) return null;
      return ((data as { design_dna?: DesignDna | null } | null)?.design_dna ??
        null) as DesignDna | null;
    },
  });
}

/** The first screens of the page: what a visitor sees, and small enough for the vision model (~800 tokens). */
const SHOT_W = 800;
const SHOT_H = 1400;

/** The top of the client's stored homepage screenshot as a JPEG data URL, or undefined (none / unreadable). */
export async function screenshotTop(clientId: string): Promise<string | undefined> {
  try {
    const { data } = await supabase
      .from("brand_assets")
      .select("path")
      .eq("client_id", clientId)
      .eq("kind", "screenshot")
      .limit(1)
      .maybeSingle();
    const path = (data as { path?: string } | null)?.path;
    if (!path) return undefined;
    const signed = await supabase.storage.from("brand-assets").createSignedUrl(path, 600);
    const url = signed.data?.signedUrl;
    if (!url) return undefined;
    const bitmap = await loadBitmap(url);
    if (!bitmap) return undefined;
    const scale = Math.min(1, SHOT_W / bitmap.width);
    const w = Math.round(bitmap.width * scale);
    const h = Math.min(SHOT_H, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, bitmap.width * scale, bitmap.height * scale);
    return canvas.toDataURL("image/jpeg", 0.7);
  } catch {
    return undefined;
  }
}

export class DnaError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfter?: number,
  ) {
    super(code);
    this.name = "DnaError";
  }
}

/** Write (or rewrite) the Design DNA: free. */
export async function writeDesignDna(clientId: string): Promise<DesignDna> {
  const shot = await screenshotTop(clientId);
  const res = await callFunction<{ status: "ok"; dna: DesignDna }>("scan-site", {
    mode: "dna",
    clientId,
    ...(shot ? { shot } : {}),
  });
  if (!res.ok)
    throw new DnaError(
      String(res.data?.error ?? "failed"),
      Number(res.data?.retryAfter) || undefined,
    );
  return res.data.dna;
}

export function useWriteDesignDna(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => writeDesignDna(clientId!),
    onSuccess: (dna) => queryClient.setQueryData(dnaKey(clientId), dna),
  });
}

/** Plain words for a Design DNA that couldn't be written. */
export function dnaErrorText(e: unknown): string {
  const code = e instanceof DnaError ? e.code : "";
  if (code === "rate_limited") return "Groq asked Blip to slow down. Try again in a minute.";
  if (code === "no_website") return "Add their website in Client settings first.";
  if (code === "not_set_up") return "Set up the brand first.";
  return "Blip couldn’t write the Design DNA just now. Try again.";
}

/** "Display 56 / 800 · caps" for the type scale table. */
export function roleLine(s: DesignDna["type"]["scale"][number]): string {
  const extras = [
    s.case === "upper" ? "caps" : s.case === "title" ? "title case" : "",
    s.tracking && s.tracking !== "normal" ? `${s.tracking} tracking` : "",
  ].filter(Boolean);
  return [`${Math.round(s.size)} px / ${s.weight}`, ...extras].join(" · ");
}

export const radiusLabel = (px: number) => (px >= 999 ? "pill" : `${px} px`);
