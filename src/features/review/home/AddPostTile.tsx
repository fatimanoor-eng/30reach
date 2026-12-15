// "Add post" (Figma 24b, 14 Dec 2026): the last tile in a link's posts. A click opens a new post; dropping or
// browsing for files (or pasting them anywhere on the page, see ReviewLinkPage) opens it with the files already
// uploading.
// Round B2 (14 Dec, decision 6): the click asks what to add: a Post, or a Profile setup item (banner, profile
// picture or bio). Files dropped, browsed or pasted are always a post.
import { Plus } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import { useAnchoredPanel } from "../../../lib/anchored-panel";
import { usePopover } from "../../../lib/usePopover";
import type { PostKind } from "../profile-rules";
import { pasteKeys } from "./paste";

const CHOICES: { kind: PostKind; label: string; hint: string }[] = [
  { kind: "post", label: "Post", hint: "For the feed, on one or more platforms" },
  { kind: "profile", label: "Profile setup", hint: "A banner, profile picture or bio" },
];

const ACCEPT = "image/*,video/mp4,video/quicktime,application/pdf";

export function AddPostTile({
  onNew,
  onFiles,
  className = "",
}: {
  onNew: (kind: PostKind) => void;
  onFiles: (files: File[]) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { open, toggle, close, wrapRef, triggerRef, panelId } = usePopover();
  const panel = useRef<HTMLUListElement>(null);
  useAnchoredPanel(open, triggerRef, panel, { align: "center" });
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`relative flex min-h-44 flex-col items-center justify-center gap-2 rounded-card border border-dashed p-4 text-center ${
        over ? "border-ink bg-surface" : "border-line-dash"
      } ${className}`}
    >
      <div ref={wrapRef} className="contents">
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          className="flex flex-col items-center gap-3 rounded-control after:absolute after:inset-0 after:content-['']"
        >
          <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface">
            <Plus size={18} aria-hidden="true" />
          </span>
          <span className="text-body-sm font-medium">Add post</span>
        </button>
        {open && (
          <ul
            ref={panel}
            id={panelId}
            popover="manual"
            aria-label="Add"
            className="fixed z-40 m-0 w-60 rounded-card border border-line bg-surface p-1 text-left text-ink shadow-xl"
          >
            {CHOICES.map((c) => (
              <li key={c.kind}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onNew(c.kind);
                  }}
                  className="flex min-h-11 w-full flex-col justify-center rounded-control px-3 py-2 text-left hover:bg-bg"
                >
                  <span className="text-body-sm font-medium">{c.label}</span>
                  <span className="text-small text-muted">{c.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="relative max-w-44 text-small text-muted">
        Drop,{" "}
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="relative z-10 inline-flex min-h-11 min-w-11 items-center justify-center underline underline-offset-2 hover:text-ink md:min-h-0"
        >
          browse
        </button>{" "}
        or paste an image ({pasteKeys()})
      </p>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="add-post-input"
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
