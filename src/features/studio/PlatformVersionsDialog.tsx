import { useMemo, useState } from "react";
import { Checkbox } from "../../components/Checkbox";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { useToast } from "../../components/toast-context";
import { canvasMeasure } from "./render/measure";
import { VisualSvg } from "./render/VisualSvg";
import { useSpecUrls, type VisualRow } from "./studio-api";
import { makeVersions, shortenOverflow, useVersionsRefresh } from "./versions-api";
import {
  defaultTicks,
  makeLabel,
  reflow,
  TARGET_IDS,
  targetFor,
  targetOf,
  type TargetId,
} from "./versions-logic";
import { SIZES, type SizeId } from "./render/spec";
import { hasSlides, toVisual } from "./visual-spec";

const ratio = (size: SizeId) => SIZES[size].w / SIZES[size].h;

/**
 * 19l "Make versions for other platforms", from the post maker, the canvas (Design with Blip) and Posts (⋯).
 * Live previews of the original re-flowed for each size by our renderer (no AI); a headline that no longer fits
 * is shortened by Blip when the versions are made (one small Groq call, only then). Each picked version becomes
 * its own draft, with its own calendar card on the same day when the original has one. Phones: a full sheet.
 */
export function PlatformVersionsDialog({
  open,
  onClose,
  original,
  made,
  onMade,
}: {
  open: boolean;
  onClose: () => void;
  /** The original post (with the maker's latest edits when opened from the maker). */
  original: VisualRow;
  /** Its versions so far (a size already made isn't offered again). */
  made: readonly VisualRow[];
  onMade?: (ids: string[]) => void;
}) {
  const toast = useToast();
  const refresh = useVersionsRefresh();
  const slides = hasSlides(original.format);
  const self = targetOf(original);
  const madeTargets = useMemo(
    () => made.map((v) => targetOf(v)).filter((t): t is TargetId => !!t),
    [made],
  );
  const [ticked, setTicked] = useState<TargetId[]>(() => defaultTicks(self, madeTargets));
  const [busy, setBusy] = useState(false);
  const urls = useSpecUrls([original.spec]);

  const previews = useMemo(
    () =>
      TARGET_IDS.map((id) => {
        const target = targetFor(id, slides);
        const { spec, overflow } = reflow(original.spec, target, original.id, canvasMeasure);
        return { id, target, spec, overflow };
      }),
    [original.spec, original.id, slides],
  );

  const picked = previews.filter((p) => ticked.includes(p.id));

  async function make() {
    if (!picked.length) return;
    setBusy(true);
    try {
      const { specs, tight } = await shortenOverflow(original.client_id, picked, canvasMeasure);
      const versions = picked.map((p, i) => ({ ...p, spec: specs[i] }));
      const ids = await makeVersions(
        original.id,
        versions.map((p) => ({
          platform: p.target.platform,
          format: p.target.format,
          card_format: p.target.cardFormat,
          spec: p.spec,
        })),
      );
      refresh();
      onClose();
      const made1 =
        ids.length === 1
          ? `Made a ${versions[0].target.label} version`
          : `Made ${ids.length} versions`;
      toast.show({
        title: made1,
        ...(tight ? { detail: "Some text is tight. Check it in the post maker." } : {}),
        pose: "success",
      });
      onMade?.(ids);
    } catch {
      toast.show({ title: "Couldn’t make the versions. Try again.", pose: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Make versions for other platforms"
      description={
        original.card_id
          ? "Same post, rearranged for each size. Each version gets its own card on the same day."
          : "Same post, rearranged for each size. Each version is its own draft."
      }
      size="xl"
      footer={
        <span className="mono-label text-muted">
          {picked.length} {picked.length === 1 ? "version" : "versions"} · Free
        </span>
      }
      primary={{
        label: busy ? "Making…" : makeLabel(picked.length),
        onClick: () => void make(),
        disabled: busy || !picked.length,
      }}
    >
      <ul aria-label="Sizes" className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3">
        {previews.map((p) => {
          const isSelf = p.id === self;
          const isMade = madeTargets.includes(p.id);
          const on = ticked.includes(p.id);
          const disabled = isSelf || isMade || busy;
          const note = isSelf ? "Original" : isMade ? "Made" : null;
          return (
            <li key={p.id} className="flex flex-col items-center gap-2">
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                disabled={disabled}
                onClick={() => setTicked((t) => (on ? t.filter((x) => x !== p.id) : [...t, p.id]))}
                className="flex h-44 w-full items-center justify-center"
              >
                {/* As big as fits an 11 rem tall box, at the size's own proportions (X is wide). */}
                <span
                  className="block"
                  style={{ width: `min(100%, calc(11rem * ${ratio(p.spec.size)}))` }}
                >
                  <VisualSvg
                    visual={toVisual(p.spec, 0, urls.data)}
                    className={`rounded-md ${on ? "ring-2 ring-ink ring-offset-2" : isMade ? "opacity-60" : ""}`}
                  />
                </span>
              </button>
              <label
                className={`flex min-h-11 items-center gap-2 text-body-sm ${disabled ? "text-muted" : "cursor-pointer"}`}
              >
                <Checkbox
                  checked={on}
                  disabled={disabled}
                  onChange={(e) =>
                    setTicked((t) =>
                      e.target.checked ? [...t, p.id] : t.filter((x) => x !== p.id),
                    )
                  }
                  size="lg"
                />
                {p.target.label}
              </label>
              <span className="-mt-2 text-center mono-label text-muted">
                {p.target.meta}
                {note ? ` · ${note}` : ""}
              </span>
              {p.overflow.length > 0 && !disabled && (
                <span className="text-center text-small text-muted">
                  Blip shortens the headline to fit
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </ResponsiveDialog>
  );
}
