// Review v2, Round C (15 Dec 2026): pins and boxes on the media, in % of the slide (PinnedMedia). Pure, tested.
// A box is its top-left corner (x, y) with w / h; review-public checks the same rules (cleanBox): inside 0–100, at
// least BOX_MIN each way.

export type PinSpot = { slide: number; x: number; y: number; w?: number | null; h?: number | null };

/** The smallest box, in % (review-public refuses smaller: BOX_MIN). */
export const BOX_MIN = 1;

export const round2 = (v: number) => Math.round(v * 100) / 100;
export const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

/** A pointer position as % of the box. */
export function percentAt(el: HTMLElement, clientX: number, clientY: number) {
  const box = el.getBoundingClientRect();
  return {
    x: clamp(((clientX - box.left) / box.width) * 100),
    y: clamp(((clientY - box.top) / box.height) * 100),
  };
}

/** The box between two points, in %, inside the media and at least BOX_MIN each way. */
export function boxBetween(a: { x: number; y: number }, b: { x: number; y: number }) {
  // The size first, then the corner, so x + w never passes 100 after rounding.
  const w = round2(Math.min(100, Math.max(BOX_MIN, Math.abs(b.x - a.x))));
  const h = round2(Math.min(100, Math.max(BOX_MIN, Math.abs(b.y - a.y))));
  const x = Math.min(round2(clamp(Math.min(a.x, b.x))), round2(100 - w));
  const y = Math.min(round2(clamp(Math.min(a.y, b.y))), round2(100 - h));
  return { x, y, w, h };
}

/** Move a pin or box by (dx, dy) %, keeping it inside. */
export function nudge(spot: PinSpot, dx: number, dy: number): PinSpot {
  const w = spot.w ?? 0;
  const h = spot.h ?? 0;
  return {
    ...spot,
    x: round2(clamp(spot.x + dx, 0, 100 - w)),
    y: round2(clamp(spot.y + dy, 0, 100 - h)),
  };
}

/**
 * Round D: the phone shows the media notes were left on. The team draws on the preview only when it shows the saved
 * media (same files, same order), so a pin never lands on a photo the client hasn't got yet.
 */
export function sameMedia(shown: readonly { key: string }[], saved: readonly { key: string }[]) {
  return shown.length === saved.length && shown.every((m, i) => m.key === saved[i].key);
}
