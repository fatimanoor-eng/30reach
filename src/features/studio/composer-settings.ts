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
};

export const DEFAULT_SETTINGS: ComposerSettings = {
  platform: "instagram",
  size: "4:5",
  photo: null,
  card: null,
};
