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
import { PinOverlay } from "./PinLayer";
import { type MediaPin, noteLabel, ratioOf } from "./pin-layer";
import { SlideButton } from "./views/parts";
import { slidesOf } from "./views/shape";

export type { PinSpot } from "./pin-rules";
export type { MediaPin } from "./pin-layer";
import type { PinSpot } from "./pin-rules";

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
  const [drawing, setDrawing] = useState(false);
  const pdf = current?.type === "pdf";
  const draftHere = draft && draft.slide === at ? draft : null;

  return (
    <div className="relative">
      <div
        data-testid="pinned-media"
        className="relative overflow-hidden bg-soft"
        style={{ aspectRatio: String(ratioOf(current)) }}
      >
        <PinOverlay
          slide={at}
          label={noteLabel(at, slides.length, pdf)}
          content={
            pdf ? (
              <PdfPage media={current} page={at} />
            ) : (
              <MediaView media={current} className="size-full" />
            )
          }
          pins={pins}
          draft={draft}
          onPlace={onPlace}
          boxes={boxes}
          active={active}
          onPin={onPin}
          onDrawing={setDrawing}
        />
        {last > 0 && (
          <>
            <SlideButton
              dir="prev"
              label={pdf ? "Previous page" : "Previous slide"}
              disabled={at === 0}
              onClick={() => onSlide(at - 1)}
            />
            <SlideButton
              dir="next"
              label={pdf ? "Next page" : "Next slide"}
              disabled={at === last}
              onClick={() => onSlide(at + 1)}
            />
          </>
        )}
      </div>
      {composer && draftHere && !drawing && <Beside spot={draftHere}>{composer}</Beside>}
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
