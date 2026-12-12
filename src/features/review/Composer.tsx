// The left card of 22d: media (drop or browse, uploads with progress, drag to reorder, the first is the cover),
// caption with the strictest limit, "Post on", "Goes live" (ET), "Review link" (with "New link…"), and
// "Add to review link" / "Save draft". Round 2 (11 Dec): PDFs (LinkedIn documents), a format per platform, and
// the poll / thread / link fields when a format needs them.
import {
  DndContext,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { AlertCircle, CalendarDays, FileText, Link2, Plus, Upload, X } from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { TextField } from "../../components/TextField";
import { Tooltip } from "../../components/Tooltip";
import { FormatFields } from "./FormatFields";
import { PlatformChips } from "./PlatformChips";
import { type ReviewLink, useCreateLink } from "./review-api";
import { mainCaptionPlatforms, normalizeUrl, saveBlockers } from "./review-formats";
import {
  charCount,
  firstLine,
  MAX_IMAGES,
  mediaSummary,
  overLimit,
  overLine,
  REVIEW_PLATFORM_NAME,
  savedAgo,
  strictestLimit,
} from "./review-rules";
import { TITLE_MAX } from "./review-share";
import type { Composer as ComposerApi, ComposerItem } from "./use-composer";

const ACCEPT =
  "image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.mov,application/pdf,.pdf";
const NEW_LINK = "__new";

export function Composer({
  composer,
  clientId,
  links,
  urls,
  onSave,
  onError,
}: {
  composer: ComposerApi;
  clientId: string;
  links: ReviewLink[];
  urls: Map<string, string> | undefined;
  onSave: (status: "draft" | "in_review") => void;
  onError: (messages: string[]) => void;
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
    poll: state.poll,
    thread: state.thread.map((p) => ({ text: p.text, media: p.items })),
    link: normalizeUrl(state.link.input)
      ? (state.link.card ?? { url: "", domain: "", title: null, image: null })
      : null,
  };
  const hasContent =
    composer.media.length > 0 || !!state.caption.trim() || !!normalizeUrl(state.link.input);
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

  return (
    <section
      aria-labelledby="composer-title"
      className="flex flex-col gap-6 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="composer-title" className="text-card">
          {state.isNew ? "New post" : "Edit post"}
        </h2>
        <StatusPill status={state.status} savedAt={state.savedAt} dirty={composer.dirty} />
      </div>

      <MediaPicker composer={composer} urls={urls} onError={onError} />

      <hr className="border-line" />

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
            Caption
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

      <hr className="border-line" />

      <PlatformChips
        value={platforms}
        media={composer.media}
        formats={formats}
        onFormat={composer.setFormat}
        onChange={(next) => update((s) => ({ ...s, platforms: next }))}
      />

      <FormatFields composer={composer} urls={urls} onError={onError} />

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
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
            <select
              id={id}
              value={state.linkId ?? ""}
              onChange={(e) => {
                if (e.target.value === NEW_LINK) setNewLinkOpen(true);
                else update((s) => ({ ...s, linkId: e.target.value || null }));
              }}
              className="min-h-11 min-w-0 flex-1 appearance-none bg-transparent py-2.5 text-body outline-none"
            >
              <option value="">No link yet</option>
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              <option value={NEW_LINK}>New link…</option>
            </select>
          )}
        </Field>
      </div>

      <div className="mt-auto flex flex-col gap-2.5 pt-2">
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

function StatusPill({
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
function Field({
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

function NewLinkDialog({
  open,
  clientId,
  onClose,
  onCreated,
}: {
  open: boolean;
  clientId: string;
  onClose: () => void;
  onCreated: (link: ReviewLink) => void;
}) {
  const create = useCreateLink(clientId);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const close = () => {
    if (create.isPending) return;
    setName("");
    setError(null);
    onClose();
  };
  const submit = () => {
    if (!trimmed || trimmed.length > 80 || create.isPending) return;
    create.mutate(trimmed, {
      onSuccess: (link) => {
        setName("");
        setError(null);
        onCreated(link);
      },
      onError: (e) => setError(e.message),
    });
  };
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title="New review link"
      description="Name it so the team knows what’s in it, e.g. the client and the week."
      primary={{
        label: create.isPending ? "Making the link…" : "Make link",
        onClick: submit,
        disabled: !trimmed || trimmed.length > 80 || create.isPending,
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          label="Name"
          value={name}
          autoFocus
          maxLength={80}
          placeholder="e.g. Week 1 or December posts"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          tone={error ? "error" : "default"}
          message={error ?? undefined}
        />
      </form>
    </ResponsiveDialog>
  );
}

// ───────────────────────────────────────────── media

function MediaPicker({
  composer,
  urls,
  onError,
}: {
  composer: ComposerApi;
  urls: Map<string, string> | undefined;
  onError: (messages: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const items = composer.state.items;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: stepTo(items.map((i) => i.key)),
    }),
  );

  const add = (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const errors = composer.addFiles([...files]);
    if (errors.length) onError(errors);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  };
  const onDragEnd = ({ active, over: target }: DragEndEvent) => {
    keyboardSlot.at = null;
    if (!target) return;
    const from = items.findIndex((i) => i.key === active.id);
    const to = items.findIndex((i) => i.key === target.id);
    if (from !== -1 && to !== -1) composer.reorder(from, to);
  };
  const full = items.length >= MAX_IMAGES || (!!items[0] && items[0].type !== "image");

  return (
    <div>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <span className="text-body-sm font-medium" id="media-label">
          Media
        </span>
        <span className="text-small text-muted">{mediaSummary(items)}</span>
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="review-file-input"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`flex w-full items-center gap-3.5 rounded-card border border-dashed px-4 py-4 text-left transition-colors hover:border-ink ${
          over ? "border-ink bg-soft" : "border-line-dash bg-surface"
        }`}
      >
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-control border border-line"
        >
          <Upload size={18} />
        </span>
        <span className="min-w-0">
          <span className="block text-body-sm">
            Drop images, a video or a PDF, or{" "}
            <span className="font-medium underline underline-offset-2">browse</span>
          </span>
          <span className="block text-small text-muted">
            PNG, JPG, MP4 up to 50 MB, PDF up to 20 MB. Several images make a carousel.
          </span>
        </span>
      </button>

      {items.length > 0 && (
        <>
          <DndContext
            sensors={sensors}
            onDragEnd={onDragEnd}
            onDragCancel={() => (keyboardSlot.at = null)}
          >
            <ol
              aria-labelledby="media-label"
              className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-7"
            >
              {items.map((item, i) => (
                <Thumb
                  key={item.key}
                  item={item}
                  index={i}
                  url={item.localUrl ?? urls?.get(item.path) ?? null}
                  onRemove={() => composer.removeItem(item.path)}
                />
              ))}
              {!full && (
                <li>
                  <button
                    type="button"
                    aria-label="Add more"
                    onClick={() => input.current?.click()}
                    className="flex aspect-[4/5] w-full items-center justify-center rounded-control border border-dashed border-line-dash text-muted hover:border-ink hover:text-ink"
                  >
                    <Plus size={18} aria-hidden="true" />
                  </button>
                </li>
              )}
            </ol>
          </DndContext>
          {items.length > 1 && (
            <p className="mt-2.5 text-small text-muted">Drag to change the order.</p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Keyboard reorder: each arrow press moves the picked-up thumbnail onto the next or previous slot. The slot is
 * counted here, not read back from the layout, so quick presses never get lost (11 Dec: the second of two quick
 * presses was sometimes measured before the first had moved the thumbnail).
 */
/** The slot the picked-up thumbnail is over during a keyboard move (one drag at a time on the page). */
const keyboardSlot: { at: number | null } = { at: null };

function stepTo(keys: string[]): KeyboardCoordinateGetter {
  return (event, { context: { active, droppableRects } }) => {
    const dir = ["ArrowRight", "ArrowDown"].includes(event.code)
      ? 1
      : ["ArrowLeft", "ArrowUp"].includes(event.code)
        ? -1
        : 0;
    if (!dir || !active) return undefined;
    event.preventDefault();
    const at = keyboardSlot.at ?? keys.indexOf(String(active.id));
    const next = Math.min(keys.length - 1, Math.max(0, at + dir));
    keyboardSlot.at = next;
    const rect = droppableRects.get(keys[next]);
    return rect ? { x: rect.left, y: rect.top } : undefined;
  };
}

function Thumb({
  item,
  index,
  url,
  onRemove,
}: {
  item: ComposerItem;
  index: number;
  url: string | null;
  onRemove: () => void;
}) {
  const {
    setNodeRef: dragRef,
    listeners,
    attributes,
    transform,
    isDragging,
  } = useDraggable({
    id: item.key,
  });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: item.key });
  const name = `${item.type === "video" ? "Video" : item.type === "pdf" ? "Document" : `Image ${index + 1}`}${index === 0 && item.type === "image" ? ", cover" : ""}`;
  const style = transform
    ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 10 }
    : undefined;
  return (
    <li
      ref={dropRef}
      data-testid="review-thumb"
      data-path={item.path}
      className={`group relative rounded-control ${isOver && !isDragging ? "ring-2 ring-ink ring-offset-2" : ""}`}
    >
      <div
        ref={dragRef}
        style={style}
        {...listeners}
        {...attributes}
        aria-label={`${name}. Press space, then the arrow keys to move it.`}
        aria-roledescription="sortable"
        className={`relative aspect-[4/5] cursor-grab touch-none overflow-hidden rounded-control bg-soft select-none ${
          index === 0 ? "outline-2 outline-ink" : ""
        } ${isDragging ? "cursor-grabbing opacity-80 shadow-md" : ""}`}
      >
        {item.type === "pdf" ? (
          <span className="flex size-full flex-col items-center justify-center gap-1 p-1 text-center text-muted-strong">
            <FileText size={20} aria-hidden="true" />
            <span className="text-small">
              {item.pages ? `${item.pages} ${item.pages === 1 ? "page" : "pages"}` : "PDF"}
            </span>
          </span>
        ) : (
          url &&
          (item.type === "video" ? (
            <video
              src={`${url}#t=0.1`}
              muted
              playsInline
              preload="metadata"
              className="size-full object-cover"
            />
          ) : (
            <img src={url} alt="" draggable={false} className="size-full object-cover" />
          ))
        )}
        <span className="absolute top-1 left-1 inline-flex size-5 items-center justify-center rounded-xs bg-surface font-mono text-label text-ink">
          {index + 1}
        </span>
        {index === 0 && item.type === "image" && (
          <span className="absolute bottom-1 left-1 rounded-xs bg-ink px-1.5 text-small text-white">
            Cover
          </span>
        )}
        {item.progress !== undefined && (
          <span className="absolute inset-x-1 bottom-1 flex flex-col gap-0.5 rounded-xs bg-surface/90 px-1 py-0.5">
            <span className="text-center font-mono text-label text-ink">
              {Math.round(item.progress * 100)}%
            </span>
            <span
              role="progressbar"
              aria-label={`Uploading ${name}`}
              aria-valuenow={Math.round(item.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="block h-1 overflow-hidden rounded-full bg-soft"
            >
              <span
                className="block h-full bg-ink transition-[width]"
                style={{ width: `${Math.round(item.progress * 100)}%` }}
              />
            </span>
          </span>
        )}
        {item.error && (
          <span
            title={item.error}
            className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-spark-tint p-1 text-center text-small text-spark-text"
          >
            <AlertCircle size={16} aria-hidden="true" />
            Didn’t upload
          </span>
        )}
      </div>
      <button
        type="button"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-3 -right-3 inline-flex size-11 items-center justify-center transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
      >
        <span className="inline-flex size-6 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-sm hover:bg-soft">
          <X size={12} aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

/** Under the buttons: the first reason, then "+N more" (tap, hover or focus it for the whole list). */
function SaveReason({ id, reasons }: { id: string; reasons: string[] }) {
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
function ReasonList({ reasons }: { reasons: string[] }) {
  return (
    <span className="flex flex-col gap-0.5" data-testid="save-reasons">
      {reasons.map((r) => (
        <span key={r}>· {r}</span>
      ))}
    </span>
  );
}
