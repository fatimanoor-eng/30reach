// The left card of 22d: title, caption with the strictest limit, "Goes live" (ET), "Review link" (with "New link…"),
// and "Add to review link" / "Save draft". Round 2 (11 Dec): PDFs (LinkedIn documents), a format per platform, and
// the poll / thread / link fields when a format needs them.
// Round B1 (14 Dec, Figma 24c): "Main caption", the Versions list (one row per platform, on or off, with the client's
// status) and the panel of the version being edited (its media, format, own caption, format fields). Above the
// buttons, which versions a save sends back to the client as "To review".
import { CalendarDays, Link2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import type { VersionStatus } from "../../../supabase/functions/_shared/review-versions";
import { Button } from "../../components/Button";
import { Tooltip } from "../../components/Tooltip";
import { NewLinkDialog } from "./NewLinkDialog";
import type { ReviewLink } from "./review-api";
import { mainCaptionPlatforms, normalizeUrl, saveBlockers } from "./review-formats";
import {
  charCount,
  firstLine,
  overLimit,
  overLine,
  REVIEW_PLATFORM_NAME,
  type ReviewPlatform,
  savedAgo,
  strictestLimit,
} from "./review-rules";
import { TITLE_MAX } from "./review-share";
import type { Composer as ComposerApi } from "./use-composer";
import { VersionPanel } from "./VersionPanel";
import { VersionsList } from "./VersionsList";
import { type SaveBlockers, useReportBlockers } from "./save-blockers";
import { NativeSelect } from "../../components/NativeSelect";
import { MediaPicker } from "./MediaPicker";

export const NEW_LINK = "__new";

export function Composer({
  composer,
  clientId,
  links,
  urls,
  statuses,
  resetNote,
  onSave,
  onError,
  onBlockers,
}: {
  composer: ComposerApi;
  clientId: string;
  links: ReviewLink[];
  urls: Map<string, string> | undefined;
  /** The client's decision on each saved version. */
  statuses: Partial<Record<ReviewPlatform, VersionStatus>>;
  /** "Saving sends Instagram back to Doug as “To review”…" ("" = nothing goes back). */
  resetNote: string;
  onSave: (status: "draft" | "in_review") => void;
  onError: (messages: string[]) => void;
  /** Overnight 1.2: why it can't be saved (the leave dialog's Save uses them). */
  onBlockers?: (blockers: SaveBlockers) => void;
}) {
  const { state, update, platforms, formats } = composer;
  // The main caption is counted against the platforms that use it (not the ones edited under the preview).
  const mainOn = mainCaptionPlatforms(platforms, state.captions, formats);
  const ownCaption = platforms.filter((p) => state.captions[p] !== undefined);
  const limit = strictestLimit(mainOn);
  const over = overLimit(state.caption, mainOn);
  const count = charCount(state.caption);
  const format = {
    platforms,
    caption: state.caption,
    captions: state.captions,
    formats,
    media: composer.media,
    own: state.own,
    poll: state.poll,
    thread: state.thread.map((p) => ({ text: p.text, media: p.items })),
    link: normalizeUrl(state.link.input)
      ? (state.link.card ?? { url: "", domain: "", title: null, image: null })
      : null,
  };
  const hasContent =
    composer.media.length > 0 ||
    Object.values(state.own).some((l) => l!.length > 0) ||
    !!state.caption.trim() ||
    !!normalizeUrl(state.link.input);
  const [newLinkOpen, setNewLinkOpen] = useState(false);

  // Why the buttons are off, most important first: the first under them, all of them in a tooltip.
  const blockers = saveBlockers({
    uploading: composer.uploading,
    failed: composer.failed,
    hasContent,
    ticked: state.platforms,
    linkId: state.linkId,
    format,
  });
  const reasonId = useId();
  useReportBlockers(blockers, onBlockers);

  return (
    <section
      aria-labelledby="composer-title"
      className="@container flex flex-col gap-6 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="composer-title" className="text-card">
          {state.isNew ? "New post" : "Edit post"}
        </h2>
        <StatusPill status={state.status} savedAt={state.savedAt} dirty={composer.dirty} />
      </div>

      <div>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <label htmlFor="review-title" className="text-body-sm font-medium">
            Title <span className="font-normal text-muted">(optional)</span>
          </label>
          <span className="font-mono text-small text-muted">
            {Array.from(state.title).length} / {TITLE_MAX}
          </span>
        </div>
        <input
          id="review-title"
          value={state.title}
          onChange={(e) => update((s) => ({ ...s, title: e.target.value }))}
          maxLength={TITLE_MAX}
          aria-describedby="title-note"
          placeholder={state.caption.trim() ? firstLine(state.caption, 60) : ""}
          className="block min-h-11 w-full rounded-control border border-line bg-surface px-3.5 text-body outline-none placeholder:text-muted focus:border-ink"
        />
        <p id="title-note" className="mt-2.5 text-small text-muted">
          The client sees it in the list. Empty: the caption’s first line.
        </p>
      </div>

      <div>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <label htmlFor="review-caption" className="text-body-sm font-medium">
            Main caption
          </label>
          {limit && (
            <span
              className={`font-mono text-small ${count > limit.limit ? "text-spark-text" : "text-muted"}`}
              aria-label={`${count} of ${limit.limit} characters`}
            >
              {count.toLocaleString("en-US")} / {limit.limit.toLocaleString("en-US")}
            </span>
          )}
        </div>
        <textarea
          id="review-caption"
          value={state.caption}
          onChange={(e) => update((s) => ({ ...s, caption: e.target.value }))}
          rows={5}
          maxLength={63206}
          aria-describedby="caption-note"
          placeholder="Write the caption as it will be posted."
          className={`block w-full resize-y rounded-control border bg-surface px-3.5 py-3 text-body outline-none placeholder:text-muted focus:border-ink ${over.length ? "border-spark" : "border-line"}`}
        />
        <p
          id="caption-note"
          className={`mt-2.5 text-small ${over.length ? "text-spark-text" : "text-muted"}`}
        >
          {over.length
            ? overLine(over)
            : limit
              ? mainOn.length > 1
                ? `Counted against ${REVIEW_PLATFORM_NAME[limit.platform]}, the shortest limit you picked.`
                : `${REVIEW_PLATFORM_NAME[limit.platform]} allows ${limit.limit.toLocaleString("en-US")} characters.`
              : ownCaption.length
                ? "Every platform has its own caption."
                : "Pick where it’s posted to see the limit."}
          {ownCaption.length > 0 && mainOn.length > 0 && (
            <>
              {" "}
              {ownCaption.map((p) => REVIEW_PLATFORM_NAME[p]).join(" and ")}{" "}
              {ownCaption.length === 1 ? "has its" : "have their"} own caption.
            </>
          )}
        </p>
      </div>

      <VersionsList composer={composer} statuses={statuses} urls={urls} />

      {state.selected && state.platforms.includes(state.selected) ? (
        <VersionPanel
          key={state.selected}
          composer={composer}
          platform={state.selected}
          urls={urls}
          onError={onError}
        />
      ) : (
        // Polish round (16 Dec): nothing is ticked on a new post; the media can still come first.
        <section
          aria-label="Main media"
          className="flex flex-col gap-3 rounded-card bg-soft p-3 md:p-4"
        >
          <MediaPicker
            composer={composer}
            items={state.items}
            target="main"
            label="Main media"
            urls={urls}
            onError={onError}
          />
          <p className="text-small text-muted">
            Pick where it’s posted above. Every platform uses this media unless you give it its own.
          </p>
        </section>
      )}

      <div className="grid gap-4 @lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Field label="Goes live" icon={<CalendarDays size={16} />} suffix="ET">
          {(id) => (
            <input
              id={id}
              type="datetime-local"
              value={state.goesLive}
              onChange={(e) => update((s) => ({ ...s, goesLive: e.target.value }))}
              // The calendar icon on the left stands in for the browser's own; a click opens the picker.
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  // Not allowed in this browser: typing still works.
                }
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent py-2.5 text-body-sm outline-none [&::-webkit-calendar-picker-indicator]:hidden"
            />
          )}
        </Field>
        <Field label="Review link" icon={<Link2 size={16} />}>
          {(id) => (
            <NativeSelect
              id={id}
              value={state.linkId ?? ""}
              onChange={(e) => {
                if (e.target.value === NEW_LINK) setNewLinkOpen(true);
                else update((s) => ({ ...s, linkId: e.target.value || null }));
              }}
              wrapClassName="-mr-3 flex-1"
              className="min-h-11 bg-transparent py-2.5 text-body outline-none"
            >
              <option value="">No link yet</option>
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              <option value={NEW_LINK}>New link…</option>
            </NativeSelect>
          )}
        </Field>
      </div>

      <div className="mt-auto flex flex-col gap-2.5 pt-2">
        {resetNote && (
          <p
            role="status"
            data-testid="reset-note"
            className="rounded-control bg-tint-you px-3 py-2 text-small text-ink"
          >
            {resetNote}
          </p>
        )}
        <Tooltip
          content={<ReasonList reasons={blockers.add} />}
          enabled={blockers.add.length > 0}
          className="w-full"
        >
          {() => (
            <div className="flex w-full gap-3">
              <Button
                fullWidth
                disabled={blockers.add.length > 0 || composer.saving}
                aria-describedby={blockers.add.length ? reasonId : undefined}
                onClick={() => onSave("in_review")}
              >
                Add to review link
              </Button>
              <Button
                variant="secondary"
                disabled={blockers.draft.length > 0 || composer.saving}
                aria-describedby={blockers.draft.length ? reasonId : undefined}
                onClick={() => onSave("draft")}
              >
                Save draft
              </Button>
            </div>
          )}
        </Tooltip>
        {blockers.add.length > 0 && <SaveReason id={reasonId} reasons={blockers.add} />}
      </div>

      <NewLinkDialog
        open={newLinkOpen}
        clientId={clientId}
        onClose={() => setNewLinkOpen(false)}
        onCreated={(link) => {
          setNewLinkOpen(false);
          update((s) => ({ ...s, linkId: link.id }));
        }}
      />
    </section>
  );
}

export function StatusPill({
  status,
  savedAt,
  dirty,
}: {
  status: "draft" | "in_review" | null;
  savedAt: string | null;
  dirty: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  // Ticks every 30 s. Right after a save, savedAt is later than `now`, which savedAgo reads as "just now".
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const name = status === "in_review" ? "In review" : "Draft";
  const text = !status
    ? "Not saved yet"
    : dirty
      ? `${name} · unsaved changes`
      : `${name} · saved ${savedAgo(savedAt!, now)}`;
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 rounded-full bg-soft px-2.5 py-1 text-small text-muted-strong"
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${status === "in_review" ? "bg-fresh" : "bg-line-dash"}`}
      />
      {text}
    </span>
  );
}

/** A label above a 44 px field with an icon (same look as TextField / SelectField). */
export function Field({
  label,
  icon,
  suffix,
  children,
}: {
  label: string;
  icon: ReactNode;
  suffix?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2.5 block text-body-sm font-medium">
        {label}
      </label>
      <div className="flex min-h-11 items-center gap-2 rounded-control border border-line bg-surface px-3 focus-within:border-ink">
        <span aria-hidden="true" className="shrink-0 text-muted">
          {icon}
        </span>
        {children(id)}
        {suffix && <span className="shrink-0 text-small text-muted">{suffix}</span>}
      </div>
    </div>
  );
}

/** Under the buttons: the first reason, then "+N more" (tap, hover or focus it for the whole list). */
export function SaveReason({ id, reasons }: { id: string; reasons: string[] }) {
  const more = reasons.length - 1;
  return (
    <>
      {/* What the buttons' aria-describedby reads: every reason, in one sentence. */}
      <span id={id} hidden>
        {reasons[0]}
        {more > 0 ? `. Also: ${reasons.slice(1).join(". ")}.` : ""}
      </span>
      <div
        className="flex flex-wrap items-center gap-x-1.5 text-small text-muted"
        data-testid="save-reason"
      >
        <span>{reasons[0]}</span>
        {more > 0 && (
          <Tooltip content={<ReasonList reasons={reasons} />}>
            {(tip) => (
              <button
                type="button"
                aria-describedby={tip["aria-describedby"]}
                onClick={tip.onToggle}
                className="-my-3 inline-flex min-h-11 items-center font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink md:my-0 md:min-h-0"
              >
                +{more} more
              </button>
            )}
          </Tooltip>
        )}
      </div>
    </>
  );
}

/** Every reason, one per line (inside a tooltip, so spans rather than a list). */
export function ReasonList({ reasons }: { reasons: string[] }) {
  return (
    <span className="flex flex-col gap-0.5" data-testid="save-reasons">
      {reasons.map((r) => (
        <span key={r}>· {r}</span>
      ))}
    </span>
  );
}
