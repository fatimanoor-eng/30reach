// S6 (4 Dec 2026, Figma 19l): versions for other platforms. SQL: supabase/migrations/*_post_versions.sql.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { shortenText } from "../../lib/ai/ai-api";
import { supabase } from "../../lib/supabase";
import type { Measure } from "./render/text-fit";
import { useVisual, type VisualRow } from "./studio-api";
import {
  applyShortened,
  isOutdated,
  type Overflow,
  reflow,
  type SpecWithSource,
} from "./versions-logic";
import type { VisualFormat, VisualSpec } from "./visual-spec";

export const postVersionsKey = (rootId: string | null | undefined) =>
  ["visuals", "versions", rootId] as const;

/** The versions of an original (oldest first, so they read in the order they were made). */
export function usePostVersions(rootId: string | null | undefined) {
  return useQuery({
    queryKey: postVersionsKey(rootId),
    enabled: !!rootId,
    queryFn: async (): Promise<VisualRow[]> => {
      const { data, error } = await supabase
        .from("visuals")
        .select("*")
        .eq("parent_id", rootId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as VisualRow[];
    },
  });
}

export type NewVersion = {
  platform: string;
  format: VisualFormat;
  card_format: string;
  spec: VisualSpec;
};

/** Makes the picked versions in one go (all or nothing); each gets its own card when the original has one. */
export async function makeVersions(visualId: string, versions: NewVersion[]): Promise<string[]> {
  const { data, error } = await supabase.rpc("make_versions", {
    p_visual: visualId,
    p_versions: versions,
  });
  if (error) throw error;
  return (data ?? []) as string[];
}

/** "Update versions from the original": the re-flowed spec saved as an ordinary edit (history keeps the old). */
export async function updateVersion(id: string, spec: VisualSpec): Promise<VisualRow> {
  const { data, error } = await supabase
    .from("visuals")
    .update({ spec, change_reason: "edit", change_note: "updated it from the original" })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as VisualRow;
}

/** Everything that shows versions, posts or cards is stale after making or updating versions. */
export function useVersionsRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["visuals"] });
    void queryClient.invalidateQueries({ queryKey: ["visual"] });
    void queryClient.invalidateQueries({ queryKey: ["visual_versions"] });
    void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
  };
}

/**
 * Blip shortens the lines that no longer fit, for several re-flowed specs in one call. A spec whose lines
 * Blip couldn't help with (or a failed call) is returned as it is: `tight` says some text is still too long.
 */
export async function shortenOverflow(
  clientId: string,
  items: readonly { spec: SpecWithSource; overflow: readonly Overflow[] }[],
  measure: Measure,
): Promise<{ specs: SpecWithSource[]; tight: boolean }> {
  const lines = items.flatMap((p) => p.overflow.map((o) => ({ text: o.text, max: o.max })));
  if (!lines.length) return { specs: items.map((p) => p.spec), tight: false };
  let got: (string | null)[] = [];
  try {
    got = (await shortenText(clientId, lines)).lines;
  } catch {
    // Keep going without: the text can be edited in the maker (its "Text is easy to read" check says so).
  }
  let k = 0;
  let tight = false;
  const specs = items.map((p) => {
    const mine = got.slice(k, k + p.overflow.length);
    k += p.overflow.length;
    if (!p.overflow.length) return p.spec;
    const fixed = applyShortened(p.spec, p.overflow, mine, measure);
    if (fixed.shortened.length < p.overflow.length) tight = true;
    return fixed.spec;
  });
  return { specs, tight };
}

/** Versions that were made from older content than the original has now (posted ones are never touched). */
export const outdatedVersions = (original: VisualSpec, versions: readonly VisualRow[]) =>
  versions.filter((v) => v.status !== "posted" && isOutdated(v.spec as SpecWithSource, original));

/** "Update versions": each outdated version re-flowed from the original at its own size and format. */
export async function updateVersionsFromOriginal(
  original: Pick<VisualRow, "id" | "client_id"> & { spec: VisualSpec },
  versions: readonly VisualRow[],
  measure: Measure,
): Promise<{ updated: number; tight: boolean }> {
  const todo = outdatedVersions(original.spec, versions);
  const flowed = todo.map((v) =>
    reflow(original.spec, { size: v.spec.size, format: v.format }, original.id, measure),
  );
  const { specs, tight } = await shortenOverflow(original.client_id, flowed, measure);
  for (let i = 0; i < todo.length; i++) await updateVersion(todo[i].id, specs[i]);
  return { updated: todo.length, tight };
}

/** The original and its versions, from either end (a version's family is its original's). */
export function useVersionFamily(row: VisualRow, liveSpec: VisualSpec) {
  const parent = useVisual(row.parent_id ?? undefined);
  const original: VisualRow | null = row.parent_id
    ? (parent.data ?? null)
    : { ...row, spec: liveSpec };
  const versions = usePostVersions(original?.id);
  return { original, versions: versions.data ?? [], isVersion: !!row.parent_id };
}
