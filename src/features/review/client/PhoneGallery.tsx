// Review v2, Round E (15 Dec 2026, Figma 23f 8010:2): "Click any phone to open it big, like a gallery. Switch views,
// draw a box, notes stay on the right." A modal over the page: the views on top (In the feed / On the profile /
// Opened), the phone big in the middle with chevrons to the views beside it, the notes and the decision on the right.
// A click on the post drops a pin, a drag draws a box; the note popover opens beside it ("New note on this area").
// Esc closes (or cancels the note being written first), arrow keys switch views.
// The phone is the usual 300 × 650 kit scaled up with a transform (pins are in % of what's on screen, so they land in
// the same place at any size).
import { GridSwitch } from "../GridSwitch";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { useNativeModal } from "../../../components/useNativeModal";
import type { PreviewView } from "../review-formats";
import { REVIEW_PLATFORM_NAME } from "../review-rules";
import { viewText } from "./page-rules";
import { ApproveAll, DecisionButtons, NotesPanel, PostPhone, ProfileNoteHint } from "./parts";
import type { PublicPost } from "./public-api";
import type { PostReviewState } from "./use-post-review";

const PHONE_W = 300;
const PHONE_H = 650;

/** How much bigger the phone can be: fills the height left (top views + bottom hint), at most 1.45×. */
function useScale() {
  const read = () =>
    Math.max(
      0.6,
      Math.min(1.45, (window.innerHeight - 150) / PHONE_H, (window.innerWidth - 560) / PHONE_W),
    );
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const on = () => setScale(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return scale;
}

export function PhoneGallery({
  s,
  post,
  views,
  view,
  onView,
  onClose,
  onNextPost,
}: {
  s: PostReviewState;
  post: PublicPost;
  views: PreviewView[];
  /** The view open, or null when closed. */
  view: PreviewView | null;
  onView: (view: PreviewView) => void;
  onClose: () => void;
  onNextPost: (() => void) | null;
}) {
  const open = view !== null;
  const modal = useNativeModal(open, onClose);
  const scale = useScale();
  const [asking, setAsking] = useState(false);
  const shown = view ?? views[0];
  const at = views.indexOf(shown);
  const noteView = views.find((v) => v !== "profile");
  const format = post.formats[s.platform] ?? null;
  const go = (step: number) => {
    const next = views[(at + step + views.length) % views.length];
    s.cancelDraft();
    onView(next);
  };

  return (
    <dialog
      {...modal}
      aria-label={`${REVIEW_PLATFORM_NAME[s.platform]}, ${viewText(s.platform, format, shown).title}`}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 backdrop:bg-ink/75"
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest("textarea, input, [data-own-keys]") || s.draft) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          go(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {open && (
        <div className="flex size-full gap-6 p-6">
          <div className="relative flex min-w-0 flex-1 flex-col items-center">
            <div className="flex w-full items-center justify-center">
              {shown === "profile" && (
                <GridSwitch className="absolute top-0 left-0 rounded-card bg-surface p-2" />
              )}
              <div
                role="radiogroup"
                aria-label="View"
                className="flex rounded-control bg-white/15 p-1 backdrop-blur"
              >
                {views.map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={v === shown}
                    onClick={() => {
                      s.cancelDraft();
                      onView(v);
                    }}
                    className={`min-h-10 rounded-[7px] px-4 text-body-sm font-medium ${
                      v === shown ? "bg-surface text-ink" : "text-white hover:bg-white/10"
                    }`}
                  >
                    {viewText(s.platform, format, v).title}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute top-0 right-0 inline-flex size-11 items-center justify-center rounded-control bg-white/15 text-white hover:bg-white/25"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 items-center gap-6 py-4">
              {views.length > 1 && (
                <ViewArrow
                  side="prev"
                  onClick={() => go(-1)}
                  label={
                    viewText(s.platform, format, views[(at - 1 + views.length) % views.length])
                      .title
                  }
                />
              )}
              <BigPhone s={s} view={shown} scale={scale} asking={asking} />
              {views.length > 1 && (
                <ViewArrow
                  side="next"
                  onClick={() => go(1)}
                  label={viewText(s.platform, format, views[(at + 1) % views.length]).title}
                />
              )}
            </div>
            {shown === "profile" && noteView ? (
              <ProfileNoteHint
                dark
                target={viewText(s.platform, format, noteView).title}
                onSwitch={() => {
                  s.cancelDraft();
                  onView(noteView);
                }}
              />
            ) : (
              <p className="text-small text-white/85">
                {shown === "profile"
                  ? "Esc to close · arrow keys switch views"
                  : "Click to pin, drag to draw a box · Esc to close · arrow keys switch views"}
              </p>
            )}
          </div>

          <NotesPanel
            s={s}
            post={post}
            asking={asking}
            onAsked={() => setAsking(false)}
            page="phone"
            className="w-82 shrink-0 self-stretch"
            footer={
              <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
                <DecisionButtons s={s} post={post} onAsk={() => setAsking(true)} stacked />
                <div className="flex items-center justify-between gap-3">
                  <ApproveAll s={s} post={post} short={approveShort(post)} />
                  {onNextPost && (
                    <button
                      type="button"
                      onClick={onNextPost}
                      className="ml-auto inline-flex min-h-11 items-center gap-1 text-small text-muted hover:text-ink md:min-h-8"
                    >
                      Next post
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            }
          />
        </div>
      )}
    </dialog>
  );
}

/** "Approve all 4 at once" (23f) when none is approved yet, else the usual line. */
const approveShort = (post: PublicPost) => {
  const left = post.versions.filter((v) => v.status !== "approved").length;
  return left === post.versions.length ? `Approve all ${left} at once` : undefined;
};

function ViewArrow({
  side,
  onClick,
  label,
}: {
  side: "prev" | "next";
  onClick: () => void;
  label: string;
}) {
  const Icon = side === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Show ${label}`}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-white/15 text-white hover:bg-white/25"
    >
      <Icon size={20} aria-hidden="true" />
    </button>
  );
}

/** The phone scaled up, and the note popover beside the pin or box being written. */
function BigPhone({
  s,
  view,
  scale,
  asking,
}: {
  s: PostReviewState;
  view: PreviewView;
  scale: number;
  asking: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLFormElement>(null);
  const draftHere = s.draft && s.draft.view === view ? s.draft : null;

  // Put the popover to the right of the draft pin or box (or to its left when there's no room): a DOM write.
  useLayoutEffect(() => {
    const el = popover.current;
    const host = wrap.current?.getBoundingClientRect();
    const mark = wrap.current?.querySelector<HTMLElement>(
      '[data-testid="draft-box"], [data-testid="draft-pin"]',
    );
    if (!el || !host || !mark) return;
    const r = mark.getBoundingClientRect();
    const room = window.innerWidth - 360 - r.right;
    const left =
      room > el.offsetWidth + 12
        ? r.right - host.left + 12
        : r.left - host.left - el.offsetWidth - 12;
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(0, r.top - host.top)}px`;
  }, [draftHere, scale]);

  return (
    <div
      ref={wrap}
      className="relative"
      style={{ width: PHONE_W * scale, height: PHONE_H * scale }}
    >
      <div
        className="absolute top-0 left-0 origin-top-left [&_figure]:w-75"
        style={{ width: PHONE_W, transform: `scale(${scale})` }}
      >
        <PostPhone s={s} view={view} drawable={!asking} />
      </div>
      {draftHere && <NotePopover ref={popover} s={s} box={draftHere.w != null} />}
    </div>
  );
}

/** 23f: "3 New note on this area", a note box, Cancel / Add note. */
function NotePopover({
  ref,
  s,
  box,
}: {
  ref: React.Ref<HTMLFormElement>;
  s: PostReviewState;
  box: boolean;
}) {
  const [text, setText] = useState("");
  const note = text.trim();
  // Focus the note box a frame later: when a click on a small phone opens the gallery with this popover, the
  // gallery's showModal() runs after this mounts and would move focus to its first control (React's autoFocus
  // isn't an attribute, so showModal doesn't see it).
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const add = async () => {
    if (!note || !s.draft) return;
    if (await s.send(note, { spot: s.draft })) setText("");
  };
  return (
    <form
      aria-label="New note"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
      ref={ref}
      className="absolute top-0 left-full z-30 w-58 rounded-card bg-surface p-3 text-ink shadow-xl"
    >
      <p className="flex items-center gap-2 text-small font-medium">
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-flash text-small font-semibold">
          {s.nextNumber}
        </span>
        {box ? "New note on this area" : "New note here"}
      </p>
      <label className="sr-only" htmlFor="gallery-note">
        New note
      </label>
      <textarea
        id="gallery-note"
        ref={field}
        rows={2}
        value={text}
        maxLength={2000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void add();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            s.cancelDraft();
          }
        }}
        placeholder="What should change here?"
        className="mt-2 [field-sizing:content] min-h-11 w-full resize-none rounded-control border border-line px-3 py-2 text-body-sm outline-none placeholder:text-muted focus:border-ink"
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="secondary" onClick={s.cancelDraft} disabled={s.busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={!note || s.busy}>
          Add note
        </Button>
      </div>
    </form>
  );
}
