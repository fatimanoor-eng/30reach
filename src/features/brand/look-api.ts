// Brand B4: "Next to competitors" and pillar stats for the latest pull (pull_looks; written only by the
// brand-insights Edge Function). Made once per pull, when the Brand page first opens on it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import type { Competitor } from "../../lib/useCompetitors";
import type { OverviewPost } from "../overview/metrics";
import type { BrandAsset } from "./brand-api";
import type { Brand } from "./brand-rules";
import { drawSheet, loadBitmap, pixelsOf } from "./look-canvas";
import {
  captionPosts,
  clientColours,
  clientPalette,
  colourWords,
  dominantColours,
  MAX_COMPETITOR_ROWS,
  type PullLook,
  SHEET_POSTS,
  sheetPosts,
} from "./look-rules";

export const lookKey = (pullId: string | null | undefined) => ["pull_look", pullId] as const;

/** The saved look for this pull, or null when it hasn't been made yet. */
export function usePullLook(pullId: string | null | undefined) {
  return useQuery({
    queryKey: lookKey(pullId),
    enabled: !!pullId,
    queryFn: async (): Promise<PullLook | null> => {
      const { data, error } = await supabase
        .from("pull_looks")
        .select("pull_id, brands, note, pillars, pillars_key, missing, updated_at")
        .eq("pull_id", pullId!)
        .maybeSingle();
      if (error) throw error;
      return (data as PullLook | null) ?? null;
    },
  });
}

export class LookError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfter: number | null = null,
  ) {
    super(code);
    this.name = "LookError";
  }
}

async function signed(bucket: string, paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 600);
  const out = new Map<string, string>();
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}

export type MakeLookInput = {
  clientId: string;
  pullId: string;
  posts: OverviewPost[];
  competitors: Competitor[];
  brand: Brand;
  photos: BrandAsset[];
  /** Try again: only the parts that failed. */
  only?: PullLook["missing"];
};

/**
 * Reads the top posts' pictures, their colours and one contact sheet in the browser, then asks
 * brand-insights for style words, pillar stats and Blip's note (2 Groq calls, 0 credits).
 */
export async function makeLook(i: MakeLookInput): Promise<PullLook> {
  const top = sheetPosts(i.posts, SHEET_POSTS);
  const order = [...top.entries()]
    .filter(([id]) => i.competitors.some((c) => c.id === id))
    .sort(
      (a, b) =>
        (b[1][0]?.likes ?? 0) +
        (b[1][0]?.comments ?? 0) -
        ((a[1][0]?.likes ?? 0) + (a[1][0]?.comments ?? 0)),
    )
    .slice(0, MAX_COMPETITOR_ROWS);
  const [thumbs, own] = await Promise.all([
    signed(
      "post-thumbs",
      order.flatMap(([, list]) => list.map((p) => p.thumbnail_path!)),
    ),
    signed(
      "brand-assets",
      i.photos.slice(0, SHEET_POSTS).map((p) => p.path),
    ),
  ]);
  const load = async (urls: (string | undefined)[]) =>
    (await Promise.all(urls.map((u) => (u ? loadBitmap(u) : null)))).filter(
      (b): b is ImageBitmap => !!b,
    );

  const clientPics = await load(i.photos.slice(0, SHEET_POSTS).map((p) => own.get(p.path)));
  const rows = [
    {
      key: "client",
      colours: clientColours(i.brand),
      palette: clientPalette(i.brand),
      postIds: [] as string[],
      pics: clientPics,
    },
  ];
  for (const [id, list] of order) {
    const pics = await load(list.map((p) => thumbs.get(p.thumbnail_path!)));
    const palette = pics.length ? dominantColours(pixelsOf(pics), 4) : [];
    rows.push({
      key: id,
      colours: colourWords(palette),
      palette,
      postIds: list.map((p) => p.id),
      pics,
    });
  }
  const withPics = rows.filter((r) => r.pics.length);
  const sheet = withPics.length
    ? drawSheet(
        withPics.map((r) => r.pics),
        SHEET_POSTS,
      )
    : null;
  rows.forEach((r) => r.pics.forEach((b) => b.close()));

  const res = await callFunction<{ look: PullLook }>("brand-insights", {
    clientId: i.clientId,
    pullId: i.pullId,
    sheet,
    rows: rows.map((r) => ({
      key: r.key,
      colours: r.colours,
      palette: r.palette,
      postIds: r.postIds,
      inSheet: r.pics.length > 0,
    })),
    captionPostIds: captionPosts(i.posts).map((p) => p.id),
    ...(i.only ? { only: i.only } : {}),
  });
  if (!res.ok)
    throw new LookError(String(res.data?.error ?? "failed"), Number(res.data?.retryAfter) || null);
  return res.data.look;
}

export function useMakeLook(pullId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: makeLook,
    onSuccess: (look) => queryClient.setQueryData(lookKey(pullId), look),
  });
}
