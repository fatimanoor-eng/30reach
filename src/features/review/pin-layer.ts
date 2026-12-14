// Round D (15 Dec 2026): what the phone previews' pins share (see PinLayer.tsx): the notes on the preview, the slide
// on screen, and a slide's shape (pins are in % of it).
import { createContext, useContext, useState } from "react";
import type { PreviewMedia } from "./identity";
import type { PinSpot } from "./pin-rules";

export type MediaPin = {
  id: string;
  n: number;
  slide: number;
  x: number;
  y: number;
  /** A box from (x, y), in %. */
  w?: number | null;
  h?: number | null;
};

export type PinLayerValue = {
  /** Open notes' pins and boxes (all slides). */
  pins: MediaPin[];
  /** The pin or box of the note being written. */
  draft: PinSpot | null;
  active: string | null;
  onPin?: (id: string) => void;
  /** Given: a click drops a pin (a drag draws a box, with `boxes`). */
  onPlace?: (spot: PinSpot) => void;
  boxes: boolean;
  slide: number;
  onSlide: (slide: number) => void;
};

export const PinLayerContext = createContext<PinLayerValue | null>(null);

export const usePinLayer = () => useContext(PinLayerContext);

/** The slide on screen: the layer's when there is one (rail and phone agree), else the view's own. */
export function useSlide(count: number): [number, (i: number) => void] {
  const layer = usePinLayer();
  const [own, setOwn] = useState(0);
  const last = Math.max(0, count - 1);
  if (layer) return [Math.min(layer.slide, last), layer.onSlide];
  return [Math.min(own, last), setOwn];
}

/** A slide's own shape, kept between 9:16 and 1.91:1: pins are in % of this box. */
export const ratioOf = (m: PreviewMedia | undefined) => {
  const r = m?.width && m.height ? m.width / m.height : 4 / 5;
  return Math.min(1.91, Math.max(9 / 16, r));
};

/** "Leave a note on slide 2" / "… on the post". */
export const noteLabel = (index: number, count: number, pdf = false) =>
  `Leave a note on ${count > 1 ? `${pdf ? "page" : "slide"} ${index + 1}` : "the post"}`;
