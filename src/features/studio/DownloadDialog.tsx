import { useId, useState } from "react";
import { Checkbox } from "../../components/Checkbox";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { useToast } from "../../components/toast-context";
import { useCalendarCard } from "../calendar/cards-api";
import {
  defaultKind,
  type DownloadKind,
  downloadChoices,
  PRIMARY_LABEL,
  runDownload,
} from "./render/download";
import { useSpecUrls, type VisualRow } from "./studio-api";

/**
 * 19g Download, from the canvas in Studio chat, the post maker and the card drawer: one PNG (single post)
 * or a ZIP of PNGs (carousel), a PDF (LinkedIn documents), or Copy for Figma (SVG on the clipboard, pastes as
 * editable layers). Open in Figma is "Coming soon" (needs the 30reach plugin). Alt text and the card's
 * caption go along as text files, ticked by default (accessibility). Phones: a bottom sheet.
 */
export function DownloadDialog({
  open,
  onClose,
  row,
}: {
  open: boolean;
  onClose: () => void;
  row: Pick<VisualRow, "title" | "spec" | "format" | "platform" | "card_id" | "origin_card_id">;
}) {
  const toast = useToast();
  const spec = row.spec;
  const urls = useSpecUrls([spec]);
  const card = useCalendarCard(row.card_id ?? row.origin_card_id);
  const caption = card.data?.caption?.trim() || null;
  const choices = downloadChoices(spec, row.platform ?? card.data?.platform);
  const [kind, setKind] = useState<DownloadKind>(() => defaultKind(row.format, spec.slides.length));
  const [alt, setAlt] = useState(true);
  const [withCaption, setWithCaption] = useState(true);
  const [busy, setBusy] = useState(false);
  const group = useId();

  async function go() {
    setBusy(true);
    try {
      await runDownload({
        kind,
        spec,
        title: row.title,
        caption,
        extras: { alt, caption: withCaption },
        urls: urls.data,
      });
      onClose();
      toast.show(
        kind === "figma"
          ? { title: "Copied. Paste it into Figma (⌘V or Ctrl+V).", pose: "success" }
          : { title: "Downloaded", pose: "success" },
      );
    } catch (e) {
      const fonts = e instanceof Error && e.message === "fonts";
      toast.show({
        title: fonts
          ? "The brand fonts didn’t load, so nothing was exported. Try again."
          : kind === "figma"
            ? "Couldn’t copy to the clipboard. Try again."
            : "Couldn’t make the files. Try again.",
        pose: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  const row2 = "flex min-h-11 cursor-pointer items-center gap-3 text-body-sm";
  return (
    <ResponsiveDialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Download"
      size="lg"
      primary={{
        label: busy ? (kind === "figma" ? "Copying…" : "Making the files…") : PRIMARY_LABEL[kind],
        onClick: () => void go(),
        disabled: busy,
      }}
    >
      <div className="flex flex-col gap-4">
        <ul
          aria-label="Format"
          className="divide-y divide-line overflow-hidden rounded-tile border border-line"
        >
          {choices.map((c) => (
            <li key={c.kind}>
              <label
                className={`flex min-h-16 cursor-pointer items-center gap-4 px-4 py-3 md:px-5 ${kind === c.kind ? "bg-soft/60" : ""}`}
              >
                <input
                  type="radio"
                  name={group}
                  checked={kind === c.kind}
                  onChange={() => setKind(c.kind)}
                  className="size-5 shrink-0 accent-ink"
                />
                <span className="min-w-0">
                  <span className="block text-body">{c.title}</span>
                  <span className="block text-small text-muted">{c.detail}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>

        <div
          aria-disabled="true"
          className="flex items-start gap-3 rounded-tile border border-dashed border-line px-4 py-3"
        >
          <div className="min-w-0 flex-1">
            <p className="text-body-sm">Open in Figma</p>
            <p className="text-small text-muted">
              With the 30reach plugin: import as editable frames in the brand’s styles.
            </p>
          </div>
          <span className="shrink-0 mono-label text-muted">Coming soon</span>
        </div>

        {kind !== "figma" && (
          <fieldset>
            <legend className="mono-label text-muted">Also include</legend>
            <label className={`${row2} mt-1`}>
              <Checkbox checked={alt} onChange={(e) => setAlt(e.target.checked)} size="lg" />
              Alt text for each slide (text file)
            </label>
            <label className={`${row2} ${caption ? "" : "cursor-not-allowed text-muted"}`}>
              <Checkbox
                checked={withCaption && !!caption}
                disabled={!caption}
                onChange={(e) => setWithCaption(e.target.checked)}
                size="lg"
              />
              <span>
                Caption and hashtags (text file)
                {!caption && !card.isLoading && (
                  <span className="text-small"> · no caption on the card yet</span>
                )}
              </span>
            </label>
          </fieldset>
        )}
      </div>
    </ResponsiveDialog>
  );
}
