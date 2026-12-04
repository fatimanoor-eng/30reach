// Studio S2: posts (visuals) and their versions. Team only (RLS). SQL: supabase/migrations/*_visuals.sql.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import type { BrandAsset } from "../brand/brand-api";
import type { Brand, BrandFonts } from "../brand/brand-rules";
import {
  type AssetRef,
  type BrandSnapshot,
  type OptionText,
  snapshotBrand,
  type VisualFormat,
  type VisualSpec,
} from "./visual-spec";

export type VisualRow = {
  id: string;
  client_id: string;
  origin_card_id: string | null;
  card_id: string | null;
  idea_id: string | null;
  /** S6: a version made for another platform: the original post (null for an original). */
  parent_id?: string | null;
  title: string;
  platform: string | null;
  format: VisualFormat;
  spec: VisualSpec;
  why: {
    text: string;
    source: {
      brand: string;
      date: string | null;
      format: string | null;
      likes: number | null;
    } | null;
    pillar: string | null;
  } | null;
  status: "draft" | "in_review" | "changes_requested" | "approved" | "posted";
  /** Review flow (3 Dec): "Changes requested by Hamza: '…'". Missing before the migration. */
  changes_by?: string | null;
  changes_at?: string | null;
  changes_note?: string | null;
  created_by?: string | null;
  /** 4 Dec: a posted post can be archived (hidden from the lists; the Posts view's Archived filter). */
  archived_at?: string | null;
  /** S4 (3 Dec): who approved it, when, and their note (19k). Missing before the migration. */
  approved_by?: string | null;
  approved_at?: string | null;
  approval_note?: string | null;
  /** S3: the AI checks (review-api.ts VisualChecks). */
  checks?: import("./review-api").VisualChecks | null;
  attached_at: string | null;
  created_at: string;
  updated_at: string;
  /** "Made this month": the attached card's day ("ON CARD · 2 DEC"). */
  card?: { date: string } | null;
};

export type VersionRow = {
  id: number;
  spec: VisualSpec;
  reason: "create" | "option" | "edit" | "restore" | "attach" | "blip";
  note: string | null;
  created_at: string;
  updated_at: string;
  actor: { full_name: string | null } | null;
};

// Every column (S4 adds approval and checks columns): safe before and after the migration.
const COLUMNS = "*";

export const visualKey = (id: string | undefined) => ["visual", id] as const;
export const versionsKey = (id: string | undefined) => ["visual_versions", id] as const;

export function useVisual(id: string | undefined) {
  return useQuery({
    queryKey: visualKey(id),
    enabled: !!id,
    queryFn: async (): Promise<VisualRow | null> => {
      const { data, error } = await supabase
        .from("visuals")
        .select(COLUMNS)
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return (data as VisualRow | null) ?? null;
    },
  });
}

/** This client's posts made since `since` (Studio home: "Made this month"). */
export function useClientVisuals(clientId: string | undefined, since: string) {
  return useQuery({
    queryKey: ["visuals", clientId, since],
    enabled: !!clientId,
    queryFn: async (): Promise<VisualRow[]> => {
      const { data, error } = await supabase
        .from("visuals")
        .select(`${COLUMNS}, card:calendar_cards!visuals_card_id_fkey(date)`)
        .eq("client_id", clientId!)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as unknown as VisualRow[];
    },
  });
}

/** The visuals attached to these cards (calendar thumbnails, the card's Visual block, the week strip). */
export function useCardVisuals(clientId: string | undefined, cardIds: readonly string[]) {
  const ids = [...cardIds].sort();
  return useQuery({
    queryKey: ["visuals", "cards", clientId, ids],
    enabled: !!clientId && ids.length > 0,
    queryFn: async (): Promise<Map<string, VisualRow>> => {
      const { data, error } = await supabase
        .from("visuals")
        .select(COLUMNS)
        .eq("client_id", clientId!)
        .in("card_id", ids);
      if (error) throw error;
      return new Map(((data ?? []) as VisualRow[]).map((v) => [v.card_id!, v]));
    },
  });
}

export function useVersions(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: versionsKey(id),
    enabled: !!id && enabled,
    queryFn: async (): Promise<VersionRow[]> => {
      const { data, error } = await supabase
        .from("visual_versions")
        .select("id, spec, reason, note, created_at, updated_at, actor:profiles(full_name)")
        .eq("visual_id", id!)
        .order("id", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as VersionRow[];
    },
  });
}

export type NewVisual = {
  client_id: string;
  origin_card_id?: string | null;
  idea_id?: string | null;
  /** Private chats (3 Dec): false = made in a chat, only its maker sees it until attached or sent. */
  shared?: boolean;
  /** The dated moment it's for (a smart start): "2026-12-25:Christmas Day". */
  moment_key?: string | null;
  title: string;
  platform: string | null;
  format: VisualFormat;
  spec: VisualSpec;
  why: VisualRow["why"];
};

export async function createVisual(v: NewVisual): Promise<VisualRow> {
  const insert = (row: Partial<NewVisual>) =>
    supabase
      .from("visuals")
      .insert({ ...row, change_reason: "create", change_note: "Blip made 4 options" })
      .select(COLUMNS)
      .single();
  let { data, error } = await insert(v);
  // Before the private-chats migration there's no shared / moment_key column: save it without them.
  if (error && /shared|moment_key/.test(error.message ?? "")) {
    const rest: Partial<NewVisual> = { ...v };
    delete rest.shared;
    delete rest.moment_key;
    ({ data, error } = await insert(rest));
  }
  if (error) throw error;
  return data as VisualRow;
}

/** Saves the spec (auto-save, an option, a restore): the database keeps the version history. */
export function useSaveVisual(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (o: {
      spec: VisualSpec;
      reason: "edit" | "option" | "restore" | "blip";
      note: string;
    }) => {
      const { data, error } = await supabase
        .from("visuals")
        .update({ spec: o.spec, change_reason: o.reason, change_note: o.note })
        .eq("id", id!)
        .select(COLUMNS)
        .single();
      // A posted post is locked (S4): say so instead of "couldn't save".
      if (error)
        throw new Error(error.message?.includes("visual_posted") ? "visual_posted" : "failed");
      return data as VisualRow;
    },
    onSuccess: (row) => {
      queryClient.setQueryData(visualKey(id), row);
      void queryClient.invalidateQueries({ queryKey: versionsKey(id) });
      // Editing an approved post sends it back to review (a trigger): the reviewers changed too.
      void queryClient.invalidateQueries({ queryKey: ["visual_reviews", id] });
    },
  });
}

/** Attach to card (19b): the card shows it (09) and the calendar day gets a thumbnail (19h). */
export function useAttachVisual(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (cardId: string) => {
      const { data, error } = await supabase
        .from("visuals")
        .update({
          card_id: cardId,
          change_reason: "attach",
          change_note: "attached it to the card",
        })
        .eq("id", id!)
        .select(COLUMNS)
        .single();
      if (error)
        throw new Error(error.message?.includes("visuals_card_id_key") ? "card_taken" : "failed");
      return data as VisualRow;
    },
    onSuccess: (row) => {
      queryClient.setQueryData(visualKey(id), row);
      void queryClient.invalidateQueries({ queryKey: ["visuals"] });
      void queryClient.invalidateQueries({ queryKey: versionsKey(id) });
    },
  });
}

export class OptionsError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfter: number | null = null,
  ) {
    super(code);
  }
}

/** "Make options": Blip's words for the 4 options (1 Groq call, 0 credits). */
export async function makeOptions(o: {
  clientId: string;
  title: string;
  hook?: string | null;
  caption?: string | null;
  platform: string | null;
  format: VisualFormat;
}): Promise<OptionText> {
  const res = await callFunction<{ text: OptionText }>("make-options", {
    clientId: o.clientId,
    title: o.title,
    hook: o.hook ?? "",
    caption: o.caption ?? "",
    platform: o.platform ?? "instagram",
    format: o.format,
  });
  if (!res.ok)
    throw new OptionsError(
      String(res.data?.error ?? "failed"),
      Number(res.data?.retryAfter) || null,
    );
  return res.data.text;
}

/** The brand as it is now, with the logo as a stored file (posts keep it if the brand changes later). */
export function brandSnapshot(
  brand: Brand,
  name: string,
  logos: readonly BrandAsset[],
  clientLogoPath: string | null,
): BrandSnapshot {
  const logo: AssetRef | null = logos[0]
    ? { bucket: logos[0].bucket, path: logos[0].path }
    : clientLogoPath
      ? { bucket: "client-logos", path: clientLogoPath }
      : null;
  return snapshotBrand({
    name,
    palette: brand.palette,
    fonts: brand.fonts as BrandFonts,
    logo,
  });
}

/** Signed URLs for a post's logo and photos (one request per bucket); path → URL. */
export function useSpecUrls(specs: readonly (VisualSpec | null | undefined)[]) {
  const refs = new Map<string, AssetRef>();
  for (const s of specs) {
    if (!s) continue;
    if (s.brand.logo) refs.set(s.brand.logo.path, s.brand.logo);
    for (const sl of s.slides) if (sl.photo) refs.set(sl.photo.path, sl.photo);
  }
  const list = [...refs.values()];
  const key = list.map((r) => `${r.bucket}:${r.path}`).sort();
  return useQuery({
    queryKey: ["spec_urls", key],
    enabled: key.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const out = new Map<string, string>();
      for (const bucket of new Set(list.map((r) => r.bucket))) {
        const paths = list.filter((r) => r.bucket === bucket).map((r) => r.path);
        const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 3600);
        for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
      }
      return out;
    },
  });
}
