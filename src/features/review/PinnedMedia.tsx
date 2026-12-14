// Review Part 2 (22a): the post's media with numbered pins on it. On the client's link a click or tap anywhere
// on it drops a pin (x / y in %, on the slide or page shown) for the next comment; the team sees the same pins
// in the composer's Feedback. Photos, videos and PDF pages (drawn at the box's size).
// Round C (15 Dec 2026, Figma 23f): click = pin, drag = box (x / y is its top-left corner, w / h in %). Boxes are drawn
// with a mouse or pen, and with a finger from tablet width up; on phones a finger only taps a pin, because dragging
// there fights scrolling. Keyboard: Enter drops a pin in the middle, then the arrow keys move it (Shift: 10 %).
// The note being written can sit beside its pin or box (`composer`, the "New note on this area" card).
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PreviewMedia } from "./identity";
import { MediaView } from "./PhoneFrame";
import { boxBetween, nudge, percentAt, round2 } from "./pin-rules";
import { SlideButton } from "./views/parts";
import { slidesOf } from "./views/shape";

export type { PinSpot } from "./pin-rules";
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

/** A drag shorter than this (px) is a click. */
const DRAG_PX = 6;

/** The slide's own shape, kept between 9:16 and 1.91:1. */
const shapeOf = (m: PreviewMedia | undefined) => {
  const r = m?.width && m.height ? m.width / m.height : 4 / 5;
  return String(Math.min(1.91, Math.max(9 / 16, r)));
};

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function PinnedMedia({
  media,
  slide,
  onSlide,
  pins,
  draft = null,
  onPlace,
  boxes = false,
  composer,
  active = null,
  onPin,
}: {
  media: PreviewMedia[];
  slide: number;
  onSlide: (slide: number) => void;
  /** Pins and boxes of open notes (all slides; only this slide's show). */
  pins: MediaPin[];
  /** The pin or box for the note being written. */
  draft?: PinSpot | null;
  /** Given: a click or tap drops a pin there (and a drag draws a box, with `boxes`). */
  onPlace?: (spot: PinSpot) => void;
  /** Drag draws a box. */
  boxes?: boolean;
  /** Shown beside the draft (23f's "New note on this area"). */
  composer?: ReactNode;
  /** A pin to point out (its note was picked). */
  active?: string | null;
  onPin?: (id: string) => void;
}) {
  const slides = slidesOf(media);
  const at = Math.min(slide, Math.max(0, slides.length - 1));
  const current = slides[at];
  const last = slides.length - 1;
  const here = pins.filter((p) => p.slide === at);
  const drag = useRef<{
    id: number;
    px: number;
    py: number;
    from: { x: number; y: number };
  } | null>(null);
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // Fingers draw boxes only from tablet width up (phones: tap = pin).
  const [wideTouch, setWideTouch] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.("(min-width: 768px)");
    if (!q) return;
    const update = () => setWideTouch(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);

  const spotAt = (x: number, y: number): PinSpot => ({ slide: at, x: round2(x), y: round2(y) });

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!onPlace || e.button !== 0) return;
    // No mousedown after it: that would focus this button and take focus from the new note's box.
    e.preventDefault();
    const from = percentAt(e.currentTarget, e.clientX, e.clientY);
    drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, from };
    const canDraw = boxes && (e.pointerType !== "touch" || wideTouch);
    if (canDraw) e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !boxes) return;
    if (e.pointerType === "touch" && !wideTouch) return;
    if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < DRAG_PX) return;
    setLive(boxBetween(d.from, percentAt(e.currentTarget, e.clientX, e.clientY)));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !onPlace) return;
    const to = percentAt(e.currentTarget, e.clientX, e.clientY);
    const drew =
      boxes &&
      (e.pointerType !== "touch" || wideTouch) &&
      Math.hypot(e.clientX - d.px, e.clientY - d.py) >= DRAG_PX;
    setLive(null);
    if (drew) onPlace({ slide: at, ...boxBetween(d.from, to) });
    else onPlace(spotAt(to.x, to.y));
  };
  // Pointers are handled above; a click with no pointer behind it is the keyboard's: a pin in the middle.
  const onKeyboardClick = (e: React.MouseEvent<HTMLElement>) => {
    if (e.detail === 0) onPlace?.(spotAt(50, 50));
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const arrow = ARROWS[e.key];
    if (!arrow || !draft || draft.slide !== at || !onPlace) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 2;
    onPlace(nudge(draft, arrow[0] * step, arrow[1] * step));
  };

  const content =
    current?.type === "pdf" ? (
      <PdfPage media={current} page={at} />
    ) : (
      <MediaView media={current} className="size-full" />
    );
  const draftHere = draft && draft.slide === at ? draft : null;
  const isBox = (p: { w?: number | null; h?: number | null }) => p.w != null && p.h != null;

  return (
    <div className="relative">
      <div
        data-testid="pinned-media"
        className="relative overflow-hidden bg-soft"
        style={{ aspectRatio: shapeOf(current) }}
      >
        {onPlace ? (
          <button
            type="button"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              drag.current = null;
              setLive(null);
            }}
            onClick={onKeyboardClick}
            onKeyDown={onKeyDown}
            // An image's own drag (the browser's) would cancel the box being drawn.
            onDragStart={(e) => e.preventDefault()}
            aria-label={`Leave a note on ${
              slides.length > 1
                ? `${current?.type === "pdf" ? "page" : "slide"} ${at + 1}`
                : "the post"
            }`}
            className={`absolute inset-0 block size-full cursor-crosshair select-none ${
              boxes ? "md:touch-none" : ""
            }`}
          >
            {content}
          </button>
        ) : (
          <div className="absolute inset-0">{content}</div>
        )}

        {here.map((p) =>
          isBox(p) ? (
            <span
              key={p.id}
              data-testid="note-box"
              className={`pointer-events-none absolute z-10 rounded-sm border-2 border-flash ${
                active === p.id ? "ring-4 ring-ink/30" : ""
              }`}
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, height: `${p.h}%` }}
            />
          ) : null,
        )}
        {here.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPin?.(p.id)}
            aria-label={`${isBox(p) ? "Box" : "Pin"} ${p.n}`}
            className="absolute z-10 inline-flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center md:size-8"
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
          >
            <span
              className={`inline-flex size-7.5 items-center justify-center rounded-full border-2 border-ink bg-flash text-small font-medium text-ink shadow ${
                active === p.id ? "ring-4 ring-ink/30" : ""
              }`}
            >
              {p.n}
            </span>
          </button>
        ))}
        {live && (
          <span
            data-testid="drawing-box"
            aria-hidden="true"
            className="pointer-events-none absolute z-10 border-2 border-dashed border-white bg-ink/10 outline outline-1 outline-ink/60"
            style={{
              left: `${live.x}%`,
              top: `${live.y}%`,
              width: `${live.w}%`,
              height: `${live.h}%`,
            }}
          />
        )}
        {!live && draftHere && isBox(draftHere) && (
          <span
            data-testid="draft-box"
            aria-hidden="true"
            className="pointer-events-none absolute z-10 border-2 border-dashed border-white bg-ink/10 outline outline-1 outline-ink/60"
            style={{
              left: `${draftHere.x}%`,
              top: `${draftHere.y}%`,
              width: `${draftHere.w}%`,
              height: `${draftHere.h}%`,
            }}
          />
        )}
        {!live && draftHere && !isBox(draftHere) && (
          <span
            data-testid="draft-pin"
            aria-hidden="true"
            className="pointer-events-none absolute z-10 inline-flex size-7.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-ink bg-flash/80 text-small font-medium text-ink"
            style={{ left: `${draftHere.x}%`, top: `${draftHere.y}%` }}
          >
            +
          </span>
        )}

        {last > 0 && (
          <>
            <SlideButton
              dir="prev"
              label={current?.type === "pdf" ? "Previous page" : "Previous slide"}
              disabled={at === 0}
              onClick={() => onSlide(at - 1)}
            />
            <SlideButton
              dir="next"
              label={current?.type === "pdf" ? "Next page" : "Next slide"}
              disabled={at === last}
              onClick={() => onSlide(at + 1)}
            />
          </>
        )}
      </div>
      {composer && draftHere && !live && <Beside spot={draftHere}>{composer}</Beside>}
    </div>
  );
}

/**
 * The note card beside its pin or box (23f): under it when there's room below, else above; lined up with its left
 * edge on the left half, its right edge on the right half; never wider than the media, never past its sides.
 */
function Beside({ spot, children }: { spot: PinSpot; children: ReactNode }) {
  const w = spot.w ?? 0;
  const bottom = spot.y + (spot.h ?? 0);
  const width = "min(18rem, 100%)";
  const room = `calc(100% - ${width})`;
  const style: React.CSSProperties = {
    width,
    ...(bottom <= 60
      ? { top: `calc(${bottom}% + 12px)` }
      : { bottom: `calc(${100 - spot.y}% + 12px)` }),
    ...(spot.x + w / 2 <= 50
      ? { left: `clamp(0px, ${spot.x}%, ${room})` }
      : { right: `clamp(0px, ${100 - spot.x - w}%, ${room})` }),
  };
  return (
    <div data-testid="note-popover" className="absolute z-20" style={style}>
      {children}
    </div>
  );
}

/** One PDF page (a LinkedIn document) at the box's width; the PDF's "slides" are its pages (slidesOf). */
function PdfPage({ media, page }: { media: PreviewMedia; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const doc = useRef<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const url = media.url;

  useEffect(() => {
    if (!url) return;
    let alive = true;
    void (async () => {
      try {
        const { openPdf } = await import("./pdf");
        const opened = await openPdf(url);
        if (!alive) return void opened.loadingTask.destroy();
        doc.current = opened;
        setReady(url);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      void doc.current?.loadingTask.destroy();
      doc.current = null;
    };
  }, [url]);

  useEffect(() => {
    if (ready !== url || !doc.current || !canvas.current) return;
    const width = canvas.current.parentElement?.clientWidth || 400;
    let stop: (() => void) | null = null;
    let alive = true;
    void import("./pdf").then(({ drawPage }) => {
      if (!alive || !doc.current || !canvas.current) return;
      const n = Math.min(page + 1, doc.current.numPages);
      const draw = drawPage(doc.current, n, canvas.current, width);
      stop = draw.cancel;
      draw.done.catch(() => undefined);
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [ready, url, page]);

  if (failed || !url)
    return (
      <span className="flex size-full items-center justify-center text-small text-muted">
        Couldn’t show the PDF
      </span>
    );
  return (
    <canvas ref={canvas} aria-label={`Page ${page + 1}`} className="block size-full bg-surface" />
  );
}
