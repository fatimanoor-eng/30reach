// Brand B4: the browser's part of "Next to competitors". It can decode the stored thumbnails (JPEG and WebP),
// read their colours and draw the contact sheet; Deno can't without an image library.

/** A picture from a signed URL, or null (a missing file just leaves a gap). */
export async function loadBitmap(url: string): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Every picture shrunk to `size`², pixels end to end (for dominantColours). */
export function pixelsOf(bitmaps: readonly ImageBitmap[], size = 48): Uint8ClampedArray {
  const out = new Uint8ClampedArray(bitmaps.length * size * size * 4);
  const c = canvas(size, size);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new Uint8ClampedArray();
  bitmaps.forEach((b, i) => {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(b, 0, 0, size, size);
    out.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
  });
  return out;
}

const CELL = 160;
const LABEL = 110;
const GAP = 4;

/**
 * One contact sheet: a row per brand ("Row 1", "Row 2"… on the left), its top posts as square crops.
 * Spike 1 Dec: one sheet like this costs ~1K Groq tokens, where separate pictures cost ~2K each.
 */
export function drawSheet(rows: readonly ImageBitmap[][], perRow: number): string | null {
  if (!rows.length) return null;
  const w = LABEL + perRow * (CELL + GAP);
  const h = rows.length * (CELL + GAP);
  const c = canvas(w, h);
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000000";
  ctx.font = "600 22px sans-serif";
  ctx.textBaseline = "middle";
  rows.forEach((pics, r) => {
    const y = r * (CELL + GAP);
    ctx.fillText(`Row ${r + 1}`, 10, y + CELL / 2);
    pics.slice(0, perRow).forEach((b, i) => {
      // centre square crop
      const side = Math.min(b.width, b.height);
      const sx = (b.width - side) / 2;
      const sy = (b.height - side) / 2;
      ctx.drawImage(b, sx, sy, side, side, LABEL + i * (CELL + GAP), y, CELL, CELL);
    });
  });
  return c.toDataURL("image/jpeg", 0.8);
}
