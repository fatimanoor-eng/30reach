// S6 (4 Dec 2026, Figma 19l; the list, the line and the update bar have no frame yet: Figma catch-up). In the
// post maker: an original lists its versions for other platforms (and offers "Update versions" once it has
// changed since they were made); a version says what it's a version of.
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { Button } from "../../components/Button";
import { ModalPresence } from "../../components/ModalPresence";
import { useToast } from "../../components/toast-context";
import { backState } from "../../lib/back-nav";
import { useClientPath } from "../../lib/useClient";
import { PlatformVersionsDialog } from "./PlatformVersionsDialog";
import { canvasMeasure } from "./render/measure";
import { StatusPill } from "./StudioReview";
import type { VisualRow } from "./studio-api";
import { outdatedVersions, updateVersionsFromOriginal, useVersionsRefresh } from "./versions-api";
import { makeVersionsText, targetFor, targetOf } from "./versions-logic";
import { hasSlides } from "./visual-spec";
import { VisualThumb } from "./VisualThumb";

/** The link under the canvas, and the dialog it opens. */
export function MakeVersionsLink({
  original,
  versions,
  className = "",
}: {
  original: VisualRow | null;
  versions: readonly VisualRow[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!original) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-11 items-center gap-1 text-body-sm hover:underline ${className}`}
      >
        {makeVersionsText(original, versions)}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <ModalPresence open={open}>
        <PlatformVersionsDialog
          open={open}
          onClose={() => setOpen(false)}
          original={original}
          made={versions}
        />
      </ModalPresence>
    </>
  );
}

/** "Version of Myth vs fact ›" under a version's title. */
export function VersionOfLine({ original }: { original: VisualRow | null }) {
  const path = useClientPath();
  const location = useLocation();
  if (!original) return null;
  return (
    <Link
      to={path(`/studio/${original.id}`)}
      state={backState(location)}
      className="inline-flex min-h-11 items-center gap-1 text-body-sm text-muted hover:text-ink md:min-h-0"
    >
      Version of {original.title || "Untitled post"}
      <ChevronRight size={14} aria-hidden="true" />
    </Link>
  );
}

/** An original's versions: each with its size and status; "Update versions" when the original changed. */
export function VersionsCard({
  original,
  versions,
}: {
  original: VisualRow;
  versions: readonly VisualRow[];
}) {
  const path = useClientPath();
  const location = useLocation();
  const toast = useToast();
  const refresh = useVersionsRefresh();
  const [busy, setBusy] = useState(false);
  if (!versions.length) return null;
  const stale = outdatedVersions(original.spec, versions);
  const slides = hasSlides(original.format);

  async function update() {
    setBusy(true);
    try {
      const { updated, tight } = await updateVersionsFromOriginal(
        original,
        versions,
        canvasMeasure,
      );
      refresh();
      const done = `Updated ${updated} ${updated === 1 ? "version" : "versions"}`;
      toast.show({
        title: done,
        ...(tight ? { detail: "Some text is tight. Check it in the post maker." } : {}),
        pose: "success",
      });
    } catch {
      refresh();
      toast.show({ title: "Couldn’t update the versions. Try again.", pose: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="maker-versions"
      className="rounded-card border border-line bg-surface p-5"
    >
      <h2 id="maker-versions" className="mb-3 ui-label">
        {versions.length} {versions.length === 1 ? "version" : "versions"} for other platforms
      </h2>
      {stale.length > 0 && (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-tile bg-soft px-3 py-2"
        >
          <span className="text-body-sm">
            The original changed since{" "}
            {stale.length === 1 ? "a version was" : `${stale.length} versions were`} made.
          </span>
          <Button variant="secondary" onClick={() => void update()} disabled={busy}>
            {busy ? "Updating…" : "Update versions"}
          </Button>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-line">
        {versions.map((v) => {
          const t = targetOf(v);
          return (
            <li key={v.id}>
              <Link
                to={path(`/studio/${v.id}`)}
                state={backState(location)}
                className="flex min-h-14 items-center gap-3 py-2 hover:bg-soft/50"
              >
                <VisualThumb spec={v.spec} className="w-10 shrink-0 rounded-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block text-body-sm">
                    {t ? targetFor(t, slides).label : v.platform}
                  </span>
                  <span className="block mono-label text-muted">
                    {v.spec.size === "doc" ? "PDF" : v.spec.size}
                  </span>
                </span>
                <StatusPill row={v} />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
