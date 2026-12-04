/**
 * Brand pill selection rules (ANNOTATIONS.md › Shared rules › Brand pills).
 * - Empty selection = "All brands".
 * - One brand = that brand only. Two to four = compare mode.
 * - Clicking a lit pill removes it. "All brands" / Clear resets.
 * - Max 4 on tablet and desktop, 2 on phones (3 Dec): one more pick is blocked (the other pills disabled).
 */

/** A competitor as the brand pills need it (from the `competitors` table). */
export type Brand = {
  id: string;
  name: string;
  initials: string;
  /** Discovery 2.0: square logo in client-logos (null = initials). */
  logo_path?: string | null;
  /** Self-audit (2 Dec): the client itself ("You"). */
  isSelf?: boolean;
};

export const MAX_COMPARE = 4;
/** Phones (390 px) have room to compare two. */
export const MAX_COMPARE_PHONE = 2;

export type SelectionMode = "all" | "single" | "compare";

/** Compare colours in selection order: 1st ink, 2nd B30 Pop, 3rd B30 Blue, 4th B30 Fresh (3 Dec). */
export const COMPARE_COLORS = ["ink", "pop", "blue", "fresh"] as const;
export type CompareColor = (typeof COMPARE_COLORS)[number];

export function selectionMode(selected: readonly string[]): SelectionMode {
  if (selected.length === 0) return "all";
  return selected.length === 1 ? "single" : "compare";
}

/** Returns the new selection. Unchanged (same array) when the pick is blocked. */
export function toggleBrand(
  selected: readonly string[],
  id: string,
  max: number = MAX_COMPARE,
): readonly string[] {
  if (selected.includes(id)) return selected.filter((s) => s !== id);
  if (selected.length >= max) return selected;
  return [...selected, id];
}

export function isBlocked(
  selected: readonly string[],
  id: string,
  max: number = MAX_COMPARE,
): boolean {
  return !selected.includes(id) && selected.length >= max;
}

export function compareColor(selected: readonly string[], id: string): CompareColor | null {
  const index = selected.indexOf(id);
  return index === -1 ? null : COMPARE_COLORS[index];
}
