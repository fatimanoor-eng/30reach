// Review v2, Round A (Figma 24a / 24b): small pieces the links list and a link's page share: a post's cover
// thumbnail, the client progress bar and the status chips.
import { FileText } from "lucide-react";
import type { ReviewMedia } from "../review-rules";
import type { ClientStatus } from "../review-share";
import type { Progress } from "./link-summary";

/** A post's cover: the image, the video's first frame, or a document icon; a soft tile when there's none. */
export function Cover({
  media,
  url,
  className = "",
}: {
  media: ReviewMedia | undefined;
  url: string | undefined;
  className?: string;
}) {
  return (
    <span className={`block overflow-hidden bg-soft ${className}`}>
      {media?.type === "pdf" ? (
        <span className="flex size-full items-center justify-center text-muted">
          <FileText size={20} aria-hidden="true" />
        </span>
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
      ) : null}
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
