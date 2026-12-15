// The media drop zone and thumbnails (22d): drop or browse, uploads with progress, drag to reorder, the first is the
// cover. Round B1 (14 Dec, 24c): the same picker edits the main media or a version's own media (`target`).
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
import { AlertCircle, FileText, Plus, Upload, X } from "lucide-react";
import { type DragEvent, useId, useRef, useState } from "react";
import { MAX_IMAGES, mediaSummary } from "./review-rules";
import type { Composer as ComposerApi, ComposerItem, MediaTarget } from "./use-composer";

const SINGLE_ACCEPT = "image/png,image/jpeg,image/webp";
const ACCEPT =
  "image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.mov,application/pdf,.pdf";

export function MediaPicker({
  composer,
  items,
  target,
  label = "Media",
  urls,
  onError,
  single = false,
  inputTestId = "review-file-input",
}: {
  composer: ComposerApi;
  /** The list it edits: the main media or a version's own. */
  items: ComposerItem[];
  target: MediaTarget;
  label?: string;
  urls: Map<string, string> | undefined;
  onError: (messages: string[]) => void;
  /** Round B2: a profile item's one photo (images only, a new one replaces it; no order, no cover). */
  single?: boolean;
  /** Overnight 1.1: a profile item has two pickers (banner, picture), each with its own file input for tests. */
  inputTestId?: string;
}) {
  const labelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: stepTo(items.map((i) => i.key)),
    }),
  );

  const add = (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const errors = composer.addFiles([...files], target);
    if (errors.length) onError(errors);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  };
  const onDragEnd = ({ active, over: hit }: DragEndEvent) => {
    keyboardSlot.at = null;
    if (!hit) return;
    const from = items.findIndex((i) => i.key === active.id);
    const to = items.findIndex((i) => i.key === hit.id);
    if (from !== -1 && to !== -1) composer.reorder(from, to, target);
  };
  const full = single || items.length >= MAX_IMAGES || (!!items[0] && items[0].type !== "image");

  return (
    <div>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <span className="text-body-sm font-medium" id={labelId}>
          {label}
        </span>
        <span className="text-small text-muted">{mediaSummary(items)}</span>
      </div>
      <input
        ref={input}
        type="file"
        accept={single ? SINGLE_ACCEPT : ACCEPT}
        multiple={!single}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid={inputTestId}
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        aria-describedby={labelId}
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
            {single ? "Drop a photo, or " : "Drop images, a video or a PDF, or "}
            <span className="font-medium underline underline-offset-2">browse</span>
          </span>
          <span className="block text-small text-muted">
            {single
              ? "PNG or JPG up to 50 MB. A new one replaces it."
              : "PNG, JPG, MP4 up to 50 MB, PDF up to 20 MB. Several images make a carousel."}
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
              aria-labelledby={labelId}
              className="mt-3 grid grid-cols-4 gap-2 @sm:grid-cols-5 @xl:grid-cols-7"
            >
              {items.map((item, i) => (
                <Thumb
                  key={item.key}
                  item={item}
                  index={i}
                  url={item.localUrl ?? urls?.get(item.path) ?? null}
                  cover={!single}
                  onRemove={() => composer.removeItem(item.path, target)}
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
          <UploadFailures items={items} />
        </>
      )}
    </div>
  );
}

/**
 * Overnight 1.4: why a file didn't upload, in words (the thumbnail's own label is short, and a tooltip never shows
 * on a phone), with what to do next.
 */
function UploadFailures({ items }: { items: readonly { error?: string }[] }) {
  const failed = items.filter((i) => i.error);
  if (!failed.length) return null;
  const reasons = [...new Set(failed.map((i) => i.error!))];
  return (
    <p role="alert" data-testid="upload-failed" className="mt-2.5 text-small text-spark-text">
      {failed.length === 1 ? "1 file didn’t upload" : `${failed.length} files didn’t upload`}:{" "}
      {reasons.join(" ")} Remove {failed.length === 1 ? "it" : "them"} and add{" "}
      {failed.length === 1 ? "it" : "them"} again.
    </p>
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
  cover,
  onRemove,
}: {
  item: ComposerItem;
  index: number;
  url: string | null;
  cover: boolean;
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
  const name = `${item.type === "video" ? "Video" : item.type === "pdf" ? "Document" : `Image ${index + 1}`}${cover && index === 0 && item.type === "image" ? ", cover" : ""}`;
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
        {cover && (
          <span className="absolute top-1 left-1 inline-flex size-5 items-center justify-center rounded-xs bg-surface font-mono text-label text-ink">
            {index + 1}
          </span>
        )}
        {cover && index === 0 && item.type === "image" && (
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
