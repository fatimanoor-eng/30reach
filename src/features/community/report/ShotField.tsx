import { ImageIcon, X } from "lucide-react";
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import { pasteKeys, usePasteFiles } from "../../review/home/paste";

const isImage = (f: File) => f.type.startsWith("image/");

/**
 * A screenshot (25b "+ Log", 25d highlights): paste it (⌘V), drop it or browse. With one, a thumbnail and Remove.
 * `pasteActive`: listen for ⌘V anywhere (the dialog), else only while focus is inside this field's card (the
 * report page has one per highlight, so a paste goes to the one you're working on).
 */
export function ShotField({
  url,
  onFile,
  onRemove,
  pasteActive = false,
  busy = false,
  label = "Screenshot",
  compact = false,
}: {
  /** The current screenshot (a signed URL or an object URL), or null. */
  url: string | null;
  onFile: (file: File) => void;
  onRemove: () => void;
  pasteActive?: boolean;
  busy?: boolean;
  label?: string;
  /** The report's highlight cards: a smaller box. */
  compact?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [focusInside, setFocusInside] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");

  // The card around this field counts as "inside" (its outcome box, its buttons).
  useEffect(() => {
    if (pasteActive) return;
    const card = box.current?.closest("[data-shot-scope]") ?? box.current;
    if (!card) return;
    const on = () => setFocusInside(true);
    const off = (e: FocusEvent) => {
      if (!card.contains(e.relatedTarget as Node | null)) setFocusInside(false);
    };
    card.addEventListener("focusin", on);
    card.addEventListener("focusout", off as EventListener);
    return () => {
      card.removeEventListener("focusin", on);
      card.removeEventListener("focusout", off as EventListener);
    };
  }, [pasteActive]);

  const take = (files: File[]) => {
    const file = files.find(isImage);
    if (!file) {
      setError("That isn’t an image. Paste or drop a screenshot.");
      return;
    }
    setError("");
    onFile(file);
  };
  usePasteFiles(take, (pasteActive || focusInside) && !busy);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take([...e.dataTransfer.files]);
  };

  return (
    <div ref={box} className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-body-sm font-medium">
        {label} <span className="font-normal text-muted">optional</span>
      </span>
      {url ? (
        <div className="flex items-start gap-3">
          <img
            src={url}
            alt="The screenshot"
            className={`rounded-tile border border-line object-cover object-top ${compact ? "h-36 w-28" : "h-24 w-24"} ${busy ? "opacity-60" : ""}`}
          />
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-body-sm text-muted hover:bg-soft hover:text-ink disabled:opacity-40 md:min-h-9"
          >
            <X size={16} aria-hidden="true" />
            Remove
          </button>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center justify-center gap-1 rounded-tile border border-dashed px-4 text-center ${compact ? "min-h-36" : "min-h-24"} ${over ? "border-ink bg-soft" : "border-line-dash"}`}
        >
          <ImageIcon size={18} aria-hidden="true" className="text-muted" />
          <p className="text-body-sm font-medium">
            {busy ? "Saving…" : `Paste a screenshot (${pasteKeys()})`}
          </p>
          <p className="text-small text-muted">
            or drop it, or{" "}
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy}
              aria-describedby={`${id}-label`}
              className="min-h-11 underline underline-offset-2 hover:text-ink md:min-h-0"
            >
              choose a file
            </button>
          </p>
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          take([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="text-small text-spark-text">
          {error}
        </p>
      )}
    </div>
  );
}
