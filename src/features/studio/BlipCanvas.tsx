import { format } from "date-fns";
import {
  CalendarPlus,
  CircleAlert,
  CircleCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Pencil,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "../../components/Button";
import { ModalPresence } from "../../components/ModalPresence";
import { useToast } from "../../components/toast-context";
import { useClientPath } from "../../lib/useClient";
import type { CalendarCard } from "../calendar/calendar-ui";
import { AttachDialog } from "./AttachDialog";
import { canvasChecks, canvasLabel } from "./blip-logic";
import { renderPng } from "./render/export";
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
  const toast = useToast();
  const urls = useSpecUrls([spec]);
  const versions = useVersions(row.id, true);
  const save = useSaveVisual(row.id);
  const attach = useAttachVisual(row.id);
  const [slide, setSlide] = useState(0);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [pickCard, setPickCard] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const at = Math.min(slide, spec.slides.length - 1);

  const checks = useMemo(
    () =>
      canvasChecks(
        spec,
        spec.slides.map((_, i) => layoutVisual(toVisual(spec, i), canvasMeasure)),
      ),
    [spec],
  );
  const label = canvasLabel(option, versions.data?.length ?? null);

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

  async function download() {
    setDownloading(true);
    try {
      for (let i = 0; i < spec.slides.length; i++) {
        const blob = await renderPng(
          toVisual(spec, i, urls.data),
          canvasMeasure,
          spec.slides[i].alt,
        );
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        const name = (row.title || "post")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 40);
        a.download = spec.slides.length > 1 ? `${name}-${i + 1}.png` : `${name}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    } catch {
      toast.show({ title: "Couldn’t make the picture. Try again.", pose: "error" });
    } finally {
      setDownloading(false);
    }
  }

  const ghost =
    "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="mono-label">{label || "Post"}</p>
        <button
          type="button"
          onClick={() => setVersionsOpen(true)}
          className="inline-flex min-h-11 items-center gap-1.5 text-body-sm text-muted hover:text-ink md:min-h-8"
        >
          <History size={14} aria-hidden="true" />
          Versions
        </button>
      </div>

      <VisualSvg
        visual={toVisual(spec, at, urls.data)}
        className="w-full overflow-hidden rounded-tile"
      />
      {spec.slides.length > 1 && (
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

      <ul aria-label="Checks" className="flex flex-col gap-1.5">
        {checks.map((c) => (
          <li key={c.id} className="flex items-center gap-2 text-body-sm">
            {c.ok ? (
              <CircleCheck size={16} aria-hidden="true" className="shrink-0" />
            ) : (
              <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-amber-text" />
            )}
            <span>
              {c.label}
              {!c.ok && <span className="sr-only"> (needs a look)</span>}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2">
        {row.card_id ? (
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
        <Link to={path(`/studio/${row.id}${chatId ? `?chat=${chatId}` : ""}`)} className={ghost}>
          <Pencil size={16} aria-hidden="true" />
          Edit by hand
        </Link>
        <button
          type="button"
          className={ghost}
          onClick={() => void download()}
          disabled={downloading}
        >
          <Download size={16} aria-hidden="true" />
          {downloading ? "Making the picture…" : "Download"}
        </button>
      </div>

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
