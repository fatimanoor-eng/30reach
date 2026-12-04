import { format } from "date-fns";
import { CalendarPlus, ChevronLeft, ChevronRight, Download, History, Pencil } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { backState } from "../../lib/back-nav";
import { Button } from "../../components/Button";
import { ModalPresence } from "../../components/ModalPresence";
import { useToast } from "../../components/toast-context";
import { useClient, useClientPath } from "../../lib/useClient";
import type { CalendarCard } from "../calendar/calendar-ui";
import { AttachDialog } from "./AttachDialog";
import {
  ApproveButton,
  ChecksList,
  MarkPostedButton,
  RequestChangesButton,
  ReviewNote,
  SendForReviewButton,
  StatusPill,
} from "./StudioReview";
import { useChecksRows, useReview } from "./use-review";
import { useCalendarCard } from "../calendar/cards-api";
import { DownloadDialog } from "./DownloadDialog";
import { canvasChecks, canvasLabel } from "./blip-logic";
import { layoutVisual } from "./render/layout";
import { canvasMeasure } from "./render/measure";
import { VisualSvg } from "./render/VisualSvg";
import {
  useAttachVisual,
  useSaveVisual,
  useSpecUrls,
  useVersions,
  type VisualRow,
} from "./studio-api";
import { toVisual } from "./visual-spec";
import { VersionsDrawer } from "./VersionsDrawer";
import { SegmentedControl } from "../../components/SegmentedControl";
import { FeedPreview } from "./FeedPreview";
import { MakeVersionsLink } from "./PostVersions";
import { useVersionFamily } from "./versions-api";
import { VisualThumb } from "./VisualThumb";

const day = (iso: string) => new Date(`${iso}T12:00:00`);

/**
 * The canvas beside the conversation (19n; full screen on phones, M28d): "Option 1 · Version 2" and
 * Versions, the post (slide by slide for carousels), the checks Studio can work out itself, then Attach to a
 * card, Edit by hand (the full post maker, 19b) and Download.
 */
export function BlipCanvas({
  row,
  option,
  chatId,
}: {
  row: VisualRow;
  option: number | null;
  /** The chat it's open in: Edit by hand comes back to it ("Back to chat"). */
  chatId?: string;
}) {
  const spec = row.spec;
  const navigate = useNavigate();
  const path = useClientPath();
  const location = useLocation();
  const toast = useToast();
  const urls = useSpecUrls([spec]);
  const versions = useVersions(row.id, true);
  const save = useSaveVisual(row.id);
  const attach = useAttachVisual(row.id);
  const [slide, setSlide] = useState(0);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [pickCard, setPickCard] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [view, setView] = useState<"post" | "feed">("post");
  const family = useVersionFamily(row, spec);
  const at = Math.min(slide, spec.slides.length - 1);
  const last = spec.slides.length - 1;
  // Live test (3 Dec): swipe between a carousel's slides on phones (the arrows and strip still work).
  const touchX = useRef<number | null>(null);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => (touchX.current = e.touches[0]?.clientX ?? null),
    onTouchEnd: (e: React.TouchEvent) => {
      const start = touchX.current;
      touchX.current = null;
      const end = e.changedTouches[0]?.clientX;
      if (start === null || end === undefined || Math.abs(end - start) < 40) return;
      setSlide(Math.max(0, Math.min(last, at + (end < start ? 1 : -1))));
    },
  };

  const checks = useMemo(
    () =>
      canvasChecks(
        spec,
        spec.slides.map((_, i) => layoutVisual(toVisual(spec, i), canvasMeasure)),
      ),
    [spec],
  );
  const label = canvasLabel(option, versions.data?.length ?? null);
  // S3 + S4: the checks (AI + code), the status and what can be done at this stage.
  const client = useClient();
  const review = useReview(row);
  const card = useCalendarCard(row.card_id ?? row.origin_card_id);
  const checkRows = useChecksRows(row, {
    brand: client.data?.short_name?.trim() || client.data?.name || "the brand",
    caption: card.data?.caption,
    captionReady: !(row.card_id ?? row.origin_card_id) || !card.isPending,
    code: checks,
    spec,
  });

  async function attachTo(c: Pick<CalendarCard, "id" | "date">) {
    try {
      await attach.mutateAsync(c.id);
      setPickCard(false);
      toast.show({
        title: `Visual attached to ${format(day(c.date), "EEE d MMM")}`,
        pose: "success",
        action: {
          label: "Open card",
          onClick: () => navigate(path(`/calendar?date=${c.date}&card=${c.id}`)),
        },
      });
    } catch (e) {
      const taken = e instanceof Error && e.message === "card_taken";
      toast.show({
        title: taken
          ? "That card already has a visual. Pick another card."
          : "Couldn’t attach the visual. Try again.",
        pose: "error",
      });
    }
  }

  const ghost =
    "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="ui-label">{label || "Post"}</span>
          <StatusPill row={row} />
        </span>
        <button
          type="button"
          onClick={() => setVersionsOpen(true)}
          className="inline-flex min-h-11 items-center gap-1.5 text-body-sm text-muted hover:text-ink md:min-h-8"
        >
          <History size={14} aria-hidden="true" />
          History
        </button>
      </div>

      {/* 19c: the post, or the post in its platform's feed with the card's caption. */}
      <SegmentedControl<"post" | "feed">
        label="Show"
        value={view}
        onChange={setView}
        options={[
          { value: "post", label: "Post" },
          { value: "feed", label: "In the feed" },
        ]}
        className="self-start"
      />
      {view === "feed" ? (
        <FeedPreview
          spec={spec}
          caption={card.data?.caption}
          platform={row.platform ?? card.data?.platform}
          format={row.format}
        />
      ) : (
        <div {...(last > 0 ? swipe : {})} className="touch-pan-y">
          <VisualSvg
            visual={toVisual(spec, at, urls.data)}
            className="w-full overflow-hidden rounded-tile"
          />
        </div>
      )}
      {view === "post" && spec.slides.length > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            aria-label="Previous slide"
            disabled={at === 0}
            onClick={() => setSlide(at - 1)}
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-surface disabled:opacity-30 md:size-8"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span className="mono-label">
            {at + 1} / {spec.slides.length}
          </span>
          <button
            type="button"
            aria-label="Next slide"
            disabled={at === spec.slides.length - 1}
            onClick={() => setSlide(at + 1)}
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-surface disabled:opacity-30 md:size-8"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {view === "post" && spec.slides.length > 1 && (
        // The slide strip: every slide, the one shown ringed (19n carousel).
        <ol
          aria-label="Slides"
          className="relative -mx-1 flex [scrollbar-width:none] gap-2 overflow-x-auto px-1 py-1"
        >
          {spec.slides.map((s, i) => (
            <li key={i} className="shrink-0">
              <button
                type="button"
                aria-label={`Slide ${i + 1}: ${s.headline}`}
                aria-current={i === at || undefined}
                onClick={() => setSlide(i)}
                className={`block w-12 rounded-md p-0.5 ${i === at ? "ring-2 ring-ink" : "ring-1 ring-line hover:ring-ink/40"}`}
              >
                <VisualThumb spec={spec} slide={i} className="overflow-hidden rounded-sm" />
              </button>
            </li>
          ))}
        </ol>
      )}

      {/* 19l: versions for other platforms (not for the person reviewing it). */}
      {!review.reviewer && (
        <MakeVersionsLink
          original={family.original}
          versions={family.versions}
          className="self-start"
        />
      )}
      <ReviewNote row={row} />
      <ChecksList rows={checkRows.rows} onRetry={checkRows.retry} />

      {review.reviewer ? (
        // Review flow (3 Dec): the person asked answers; never two primary buttons, no Attach / Send.
        <div className="flex flex-col gap-2">
          <ApproveButton row={row} fullWidth />
          <RequestChangesButton row={row} fullWidth />
          <button
            type="button"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 text-body-sm text-muted hover:text-ink md:min-h-10"
            onClick={() => setDownloadOpen(true)}
          >
            <Download size={16} aria-hidden="true" />
            Download
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {review.approved && <MarkPostedButton row={row} fullWidth />}
          {review.approved || review.locked ? null : row.card_id ? (
            <Link to={path(`/calendar?card=${row.card_id}`)} className={ghost}>
              <CalendarPlus size={16} aria-hidden="true" />
              Open card
            </Link>
          ) : (
            <Button
              fullWidth
              icon={<CalendarPlus size={16} aria-hidden="true" />}
              onClick={() => setPickCard(true)}
              disabled={attach.isPending}
            >
              {attach.isPending ? "Attaching…" : "Attach to a card"}
            </Button>
          )}
          {!review.approved && !review.locked && review.canSend && (
            <SendForReviewButton row={row} fullWidth />
          )}
          {!review.locked && (
            <Link
              to={path(`/studio/${row.id}${chatId ? `?chat=${chatId}` : ""}`)}
              state={backState(location)}
              className={ghost}
            >
              <Pencil size={16} aria-hidden="true" />
              Edit by hand
            </Link>
          )}
          <button type="button" className={ghost} onClick={() => setDownloadOpen(true)}>
            <Download size={16} aria-hidden="true" />
            Download
          </button>
        </div>
      )}

      <ModalPresence open={versionsOpen}>
        <VersionsDrawer
          open={versionsOpen}
          onClose={() => setVersionsOpen(false)}
          visualId={row.id}
          onRestore={(old, when) => {
            save.mutate({
              spec: old,
              reason: "restore",
              note: `restored ${format(when, "HH:mm")}`,
            });
            setVersionsOpen(false);
            setSlide(0);
          }}
        />
      </ModalPresence>
      <ModalPresence open={downloadOpen}>
        <DownloadDialog open={downloadOpen} onClose={() => setDownloadOpen(false)} row={row} />
      </ModalPresence>
      <ModalPresence open={pickCard}>
        <AttachDialog
          open={pickCard}
          onClose={() => setPickCard(false)}
          busy={attach.isPending}
          onPick={(c) => void attachTo(c)}
        />
      </ModalPresence>
    </div>
  );
}
