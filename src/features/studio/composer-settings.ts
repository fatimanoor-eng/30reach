// Design with Blip: what the composer's tools are set to (Photo, Platform · size, From a card).
import type { Platform } from "../../lib/platforms";
import type { CalendarCard } from "../calendar/calendar-ui";
import type { SizeId } from "./render/spec";
import type { AssetRef } from "./visual-spec";

export type ComposerSettings = {
  platform: Platform;
  size: SizeId;
  photo: AssetRef | null;
  card: Pick<CalendarCard, "id" | "date" | "title"> | null;
  /** Live test (2 Dec): an inspiration image to redesign in the brand (a ≤ 768 px JPEG data URL). */
  inspiration: string | null;
};

export const DEFAULT_SETTINGS: ComposerSettings = {
  platform: "instagram",
  size: "4:5",
  photo: null,
  card: null,
  inspiration: null,
};

/**
 * An inspiration image → a JPEG data URL ≤ 768 px on the long side (~700 vision tokens, well under Groq's
 * 4 MB limit). Never uploaded or stored: it goes with one message, and only Blip's description is kept.
 */
export async function inspirationFrom(file: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return null;
  }
}
