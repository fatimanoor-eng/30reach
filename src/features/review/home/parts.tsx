// Review v2, Round A (Figma 24a / 24b): small pieces the links list and a link's page share: a post's cover
// thumbnail, the client progress bar and the status chips.
import { FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReviewMedia } from "../review-rules";
import type { ClientStatus } from "../review-share";
import type { Progress } from "./link-summary";

/**
 * A post's cover: the image, the video's first frame, the document's first page (`page`, on the link's cards), or
 * the caption's opening for a text-only post (`text`); a soft tile when there's none.
 */
export function Cover({
  media,
  url,
  text,
  page = false,
  className = "",
}: {
  media: ReviewMedia | undefined;
  url: string | undefined;
  text?: string;
  page?: boolean;
  className?: string;
}) {
  return (
    <span className={`block overflow-hidden bg-soft ${className}`}>
      {media?.type === "pdf" ? (
        page && url ? (
          <PdfPage url={url} />
        ) : (
          <DocIcon />
        )
      ) : url && media?.type === "video" ? (
        <video
          src={`${url}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          className="size-full object-cover"
        />
      ) : url ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : !media && text?.trim() ? (
        <span className="line-clamp-6 block px-4 pt-12 text-body break-words whitespace-pre-line text-muted">
          {text.trim()}
        </span>
      ) : null}
    </span>
  );
}

function DocIcon() {
  return (
    <span className="flex size-full items-center justify-center text-muted">
      <FileText size={20} aria-hidden="true" />
    </span>
  );
}

/** A document's first page, drawn small with pdf.js (loaded only when a document card shows); the icon until then. */
function PdfPage({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    let close: (() => void) | null = null;
    void (async () => {
      try {
        const { openPdf, drawPage } = await import("../pdf");
        const doc = await openPdf(url);
        close = () => void doc.loadingTask.destroy();
        if (!alive || !canvas.current) return close();
        const draw = drawPage(doc, 1, canvas.current, canvas.current.clientWidth || 200);
        stop = draw.cancel;
        await draw.done;
        if (alive) setDrawn(true);
      } catch {
        // Stays the icon.
      }
    })();
    return () => {
      alive = false;
      stop?.();
      close?.();
    };
  }, [url]);
  return (
    <span className="relative block size-full">
      {!drawn && (
        <span className="absolute inset-0">
          <DocIcon />
        </span>
      )}
      <canvas
        ref={canvas}
        data-testid="cover-page"
        className={`block w-full bg-surface ${drawn ? "" : "invisible"}`}
      />
    </span>
  );
}

const SEGMENT: Record<ClientStatus, string> = {
  approved: "bg-fresh",
  changes: "bg-spark-text",
  waiting: "bg-line-strong",
};

/** The client progress bar: one segment per post in review (24a / 24b). Decorative: the label says it. */
export function ProgressBar({
  progress,
  className = "",
}: {
  progress: Progress;
  className?: string;
}) {
  if (!progress.total) return <span className={`block h-1.5 rounded-full bg-soft ${className}`} />;
  return (
    <span aria-hidden="true" className={`flex h-1.5 gap-0.5 ${className}`}>
      {progress.segments.map((s, i) => (
        <span
          key={i}
          className={`h-full flex-1 first:rounded-l-full last:rounded-r-full ${SEGMENT[s]}`}
        />
      ))}
    </span>
  );
}

export type ChipTone = "approved" | "changes" | "notes" | "waiting";
const CHIP: Record<ChipTone, { box: string; dot: string }> = {
  approved: { box: "bg-status-approved text-fresh", dot: "bg-fresh" },
  changes: { box: "bg-spark-tint text-spark-text", dot: "bg-spark-text" },
  notes: { box: "bg-spark-tint text-spark-text", dot: "bg-spark" },
  waiting: { box: "bg-soft text-muted-strong", dot: "bg-muted-strong" },
};

/** "● 1 change asked" (24a / 24b status chips). */
export function Chip({ tone, children }: { tone: ChipTone; children: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-small whitespace-nowrap ${CHIP[tone].box}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${CHIP[tone].dot}`} />
      {children}
    </span>
  );
}

/** The link status pill: "Open until 8 Jan" or "Ended". */
export function LinkStatusPill({ label, ended }: { label: string; ended: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-small whitespace-nowrap ${
        ended ? "bg-soft text-muted" : "bg-soft text-muted-strong"
      }`}
    >
      {label}
    </span>
  );
}
