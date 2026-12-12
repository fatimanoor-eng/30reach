// Review Part 2 (22a): the post's media with numbered pins on it. On the client's link a click or tap anywhere
// on it drops a pin (x / y in %, on the slide or page shown) for the next comment; the team sees the same pins
// in the composer's Feedback. Photos, videos and PDF pages (drawn at the box's size).
import { useEffect, useRef, useState } from "react";
import type { PreviewMedia } from "./identity";
import { MediaView } from "./PhoneFrame";
import { SlideButton } from "./views/parts";
import { slidesOf } from "./views/shape";

export type MediaPin = { id: string; n: number; slide: number; x: number; y: number };
export type PinSpot = { slide: number; x: number; y: number };

/** The slide's own shape, kept between 9:16 and 1.91:1. */
const shapeOf = (m: PreviewMedia | undefined) => {
  const r = m?.width && m.height ? m.width / m.height : 4 / 5;
  return String(Math.min(1.91, Math.max(9 / 16, r)));
};

export function PinnedMedia({
  media,
  slide,
  onSlide,
  pins,
  draft = null,
  onPlace,
  active = null,
  onPin,
}: {
  media: PreviewMedia[];
  slide: number;
  onSlide: (slide: number) => void;
  /** Pins of open comments (all slides; only this slide's show). */
  pins: MediaPin[];
  /** The pin for the comment being written. */
  draft?: PinSpot | null;
  /** Given: a click or tap drops a pin there. */
  onPlace?: (spot: PinSpot) => void;
  /** A pin to point out (its comment was picked). */
  active?: string | null;
  onPin?: (id: string) => void;
}) {
  const slides = slidesOf(media);
  const at = Math.min(slide, Math.max(0, slides.length - 1));
  const current = slides[at];
  const last = slides.length - 1;
  const here = pins.filter((p) => p.slide === at);

  const place = (e: React.MouseEvent<HTMLElement>) => {
    if (!onPlace) return;
    const box = e.currentTarget.getBoundingClientRect();
    // A keyboard "click" has no position: the middle.
    const keyboard = e.detail === 0;
    const x = keyboard ? 50 : ((e.clientX - box.left) / box.width) * 100;
    const y = keyboard ? 50 : ((e.clientY - box.top) / box.height) * 100;
    onPlace({
      slide: at,
      x: Math.round(Math.min(100, Math.max(0, x)) * 100) / 100,
      y: Math.round(Math.min(100, Math.max(0, y)) * 100) / 100,
    });
  };

  const content =
    current?.type === "pdf" ? (
      <PdfPage media={current} page={at} />
    ) : (
      <MediaView media={current} className="size-full" />
    );

  return (
    <div
      data-testid="pinned-media"
      className="relative overflow-hidden bg-soft"
      style={{ aspectRatio: shapeOf(current) }}
    >
      {onPlace ? (
        <button
          type="button"
          onClick={place}
          aria-label={`Leave a note on ${
            slides.length > 1
              ? `${current?.type === "pdf" ? "page" : "slide"} ${at + 1}`
              : "the post"
          }`}
          className="absolute inset-0 block size-full cursor-crosshair"
        >
          {content}
        </button>
      ) : (
        <div className="absolute inset-0">{content}</div>
      )}

      {here.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onPin?.(p.id)}
          aria-label={`Pin ${p.n}`}
          className={`absolute z-10 inline-flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center md:size-8`}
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
      {draft && draft.slide === at && (
        <span
          data-testid="draft-pin"
          aria-hidden="true"
          className="pointer-events-none absolute z-10 inline-flex size-7.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-ink bg-flash/80 text-small font-medium text-ink"
          style={{ left: `${draft.x}%`, top: `${draft.y}%` }}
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
