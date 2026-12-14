// Format pieces several platforms draw in their own style (round 2, 11 Dec): link cards, polls and LinkedIn's
// document (PDF pages drawn by pdf.js at preview size, loaded only when a document is shown).
import { FileText, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PreviewMedia } from "../identity";
import { PinOverlay } from "../PinLayer";
import { noteLabel, usePinLayer, useSlide } from "../pin-layer";
import type { LinkCard as Card, Poll } from "../review-formats";
import { SlideButton } from "./parts";

/** The link's card. Facebook / LinkedIn: picture, then the title and domain on grey. X: the domain on the picture. */
export function LinkCard({
  link,
  style,
}: {
  link: Card | null;
  style: "facebook" | "x" | "linkedin";
}) {
  if (!link)
    return (
      <div className="mx-3 flex items-center gap-2 rounded-tile border border-dashed border-line-dash px-3 py-4 text-small text-muted">
        <Link2 size={16} aria-hidden="true" /> Add the link to see its card.
      </div>
    );
  const image = link.image ? (
    <img src={link.image} alt="" className="block aspect-[1.91/1] w-full bg-soft object-cover" />
  ) : null;
  if (!link.title && !image)
    // The page couldn't be read: a plain card with the domain.
    return (
      <div
        data-testid="link-card"
        className={`flex items-center gap-2.5 border border-line px-3 py-3 ${style === "x" ? "rounded-tile" : "mx-0"}`}
      >
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-soft text-muted">
          <Link2 size={16} aria-hidden="true" />
        </span>
        <span className="min-w-0 truncate text-small text-muted-strong">{link.domain}</span>
      </div>
    );
  if (style === "x")
    return (
      <div data-testid="link-card">
        <div className="relative overflow-hidden rounded-tile border border-line">
          {image ?? <div className="aspect-[1.91/1] bg-soft" />}
          {link.title && (
            <span className="absolute bottom-2 left-2 max-w-[85%] truncate rounded-xs bg-ink/70 px-1.5 text-small text-white">
              {link.title}
            </span>
          )}
        </div>
        <p className="mt-1 text-small text-muted">From {link.domain}</p>
      </div>
    );
  return (
    <div data-testid="link-card" className="overflow-hidden border-y border-line bg-soft">
      {image}
      <div className="px-3 py-2.5">
        {style === "facebook" && <p className="text-small text-muted uppercase">{link.domain}</p>}
        {link.title && <p className="line-clamp-2 text-small font-medium">{link.title}</p>}
        {style === "linkedin" && <p className="text-small text-muted">{link.domain}</p>}
      </div>
    </div>
  );
}

/** A poll the way X and LinkedIn show it before anyone votes, with "0 votes · N days left". */
export function PollBox({
  poll,
  question,
  footer,
  style,
}: {
  poll: Poll | null;
  question: string;
  footer: string;
  style: "x" | "linkedin";
}) {
  const options = (poll?.options ?? []).map((o) => o.trim()).filter(Boolean);
  const list = (
    <ul aria-label="Poll options" className="flex flex-col gap-2">
      {(options.length ? options : ["Option 1", "Option 2"]).map((o, i) => (
        <li
          key={i}
          className={`rounded-full border px-3 py-1.5 text-small font-medium ${
            options.length ? "border-blue text-blue" : "border-line text-muted"
          } ${style === "x" ? "text-center" : ""}`}
        >
          {o}
        </li>
      ))}
    </ul>
  );
  if (style === "x")
    return (
      <div className="mt-2.5" data-testid="poll">
        {list}
        <p className="mt-2 text-small text-muted">{footer}</p>
      </div>
    );
  return (
    <div className="mx-3 rounded-tile border border-line p-3" data-testid="poll">
      <p className="text-small font-medium break-words">{question || "Your question"}</p>
      <p className="mt-0.5 mb-2.5 text-small text-muted">
        The author can see how you vote. <span className="text-blue">Learn more</span>
      </p>
      {list}
      <p className="mt-2 text-small text-muted">{footer}</p>
    </div>
  );
}

/**
 * LinkedIn's document post: the PDF's pages, swipeable, with "1 / 12" on a dark bar. pdf.js loads here, the
 * first time a document is shown; each page is drawn at the phone's width (not full resolution).
 */
export function DocumentView({ media }: { media: PreviewMedia | undefined }) {
  const layer = usePinLayer();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [total, setTotal] = useState<number | null>(media?.pages ?? null);
  /** The page on the canvas once pdf.js has finished drawing it. */
  const [drawn, setDrawn] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const doc = useRef<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const url = media?.url ?? null;

  useEffect(() => {
    if (!url) return;
    let alive = true;
    void (async () => {
      try {
        const { openPdf } = await import("../pdf");
        const opened = await openPdf(url);
        if (!alive) return void opened.loadingTask.destroy();
        doc.current = opened;
        setTotal(opened.numPages);
        setState("ready");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
      void doc.current?.loadingTask.destroy();
      doc.current = null;
    };
  }, [url]);

  // The page is the notes' slide (PinLayer) when the preview carries them: page n = slide n − 1.
  const [slide, setSlide] = useSlide(total ?? 1);
  const shown = slide + 1;
  const setPage = (n: number) => setSlide(n - 1);
  useEffect(() => {
    if (state !== "ready" || !doc.current || !canvas.current) return;
    const width = box.current?.clientWidth || 280;
    let stop: (() => void) | null = null;
    let alive = true;
    void import("../pdf").then(({ drawPage }) => {
      if (!alive || !doc.current || !canvas.current) return;
      const draw = drawPage(doc.current, shown, canvas.current, width);
      stop = draw.cancel;
      draw.done.then(() => alive && setDrawn(shown)).catch(() => undefined);
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [state, shown]);

  return (
    <div data-testid="document" className="overflow-hidden border-y border-line">
      <div className="flex items-center justify-between gap-2 bg-ink px-3 py-1.5 text-small text-white">
        <span className="flex min-w-0 items-center gap-1.5">
          <FileText size={12} aria-hidden="true" />
          <span className="truncate">Document</span>
        </span>
        <span className="font-mono">
          {shown} / {total ?? "?"}
        </span>
      </div>
      <div
        ref={box}
        data-testid={layer ? "pinned-media" : undefined}
        className="relative overflow-hidden bg-soft"
        style={{ aspectRatio: aspect(media) }}
      >
        {state === "ready" ? (
          layer ? (
            <PinOverlay
              slide={slide}
              label={noteLabel(slide, total ?? 1, true)}
              content={
                <canvas
                  ref={canvas}
                  aria-busy={drawn !== shown}
                  data-drawn={drawn}
                  aria-label={`Page ${shown}`}
                  className="block size-full bg-surface"
                />
              }
              pins={layer.pins}
              draft={layer.draft}
              onPlace={layer.onPlace}
              boxes={layer.boxes}
              active={layer.active}
              onPin={layer.onPin}
            />
          ) : (
            <canvas
              ref={canvas}
              aria-busy={drawn !== shown}
              data-drawn={drawn}
              aria-label={`Page ${shown}`}
              className="block size-full bg-surface"
            />
          )
        ) : (
          <span className="flex size-full items-center justify-center text-small text-muted">
            {state === "error" || !url ? "Couldn’t show the PDF" : "Loading pages…"}
          </span>
        )}
        {(total ?? 1) > 1 && (
          <>
            <SlideButton
              dir="prev"
              label="Previous page"
              disabled={shown <= 1}
              onClick={() => setPage(shown - 1)}
            />
            <SlideButton
              dir="next"
              label="Next page"
              disabled={shown >= (total ?? 1)}
              onClick={() => setPage(shown + 1)}
            />
          </>
        )}
      </div>
    </div>
  );
}

/** The document's page shape (first page), kept between 4:5 and 1.91:1 like LinkedIn. */
function aspect(m: PreviewMedia | undefined) {
  const r = m?.width && m.height ? m.width / m.height : 4 / 5;
  return String(Math.min(1.91, Math.max(0.8, r)));
}
