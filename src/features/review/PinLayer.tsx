// Round D (15 Dec 2026): pins and boxes on the phone previews. The views draw the post's media through <Shot> (and the
// carousel); when a PinLayer is provided, each shot carries the notes of its slide and, for the team, takes new ones.
//   - A pin's x / y are % of the slide's own shape (the same box on every view), so a pin lands on the same spot
//     whatever crops it: the 4:5 feed, a Facebook collage tile, full screen. The shot keeps that box and covers its
//     cell with it (container query units), the way object-cover does.
//   - The slide shown is the layer's, so the notes rail and the phone agree on it.
//   - No onPlace: read-only (the client's "On a phone"). Profile views carry no pins (<NoPins>).
import { Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PreviewMedia } from "./identity";
import { MediaView, SoundToggle } from "./PhoneFrame";
import { type MediaPin, noteLabel, PinLayerContext, ratioOf, usePinLayer } from "./pin-layer";
import { boxBetween, nudge, percentAt, type PinSpot, round2 } from "./pin-rules";

/** Views with no pins (profiles: the tile is a thumbnail, not the post). */
export function NoPins({ children }: { children: ReactNode }) {
  return <PinLayerContext.Provider value={null}>{children}</PinLayerContext.Provider>;
}

/** A drag shorter than this (px) is a click. */
const DRAG_PX = 6;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Fingers draw boxes only from tablet width up (phones: tap = pin). */
function useWideTouch() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.("(min-width: 768px)");
    if (!q) return;
    const update = () => setWide(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return wide;
}

const isBox = (p: { w?: number | null; h?: number | null }) => p.w != null && p.h != null;

/**
 * The slide's content with its pins and boxes, filling the positioned box it's in (that box is the slide's shape).
 * With onPlace the content is a button: click = pin, drag = box, Enter = a pin in the middle, arrows move it.
 */
export function PinOverlay({
  slide,
  label,
  content,
  pins,
  draft,
  onPlace,
  boxes,
  active,
  onPin,
  onDrawing,
}: {
  slide: number;
  /** The button's name ("Leave a note on slide 2"). */
  label: string;
  content: ReactNode;
  pins: MediaPin[];
  draft: PinSpot | null;
  onPlace?: (spot: PinSpot) => void;
  boxes: boolean;
  active: string | null;
  onPin?: (id: string) => void;
  /** A box is being drawn (the composer waits). */
  onDrawing?: (drawing: boolean) => void;
}) {
  const here = pins.filter((p) => p.slide === slide);
  const drag = useRef<{
    id: number;
    px: number;
    py: number;
    from: { x: number; y: number };
  } | null>(null);
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const wideTouch = useWideTouch();
  const setDrawing = (box: typeof live) => {
    setLive(box);
    onDrawing?.(!!box);
  };

  const spotAt = (x: number, y: number): PinSpot => ({ slide, x: round2(x), y: round2(y) });

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!onPlace || e.button !== 0) return;
    // No mousedown after it: that would focus this button and take focus from the new note's box.
    e.preventDefault();
    // The carousel under it must not take this as a swipe.
    e.stopPropagation();
    const from = percentAt(e.currentTarget, e.clientX, e.clientY);
    drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, from };
    const canDraw = boxes && (e.pointerType !== "touch" || wideTouch);
    if (canDraw) e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !boxes) return;
    if (e.pointerType === "touch" && !wideTouch) return;
    if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < DRAG_PX) return;
    setDrawing(boxBetween(d.from, percentAt(e.currentTarget, e.clientX, e.clientY)));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !onPlace) return;
    const to = percentAt(e.currentTarget, e.clientX, e.clientY);
    const drew =
      boxes &&
      (e.pointerType !== "touch" || wideTouch) &&
      Math.hypot(e.clientX - d.px, e.clientY - d.py) >= DRAG_PX;
    setDrawing(null);
    if (drew) onPlace({ slide, ...boxBetween(d.from, to) });
    else onPlace(spotAt(to.x, to.y));
  };
  // Pointers are handled above; a click with no pointer behind it is the keyboard's: a pin in the middle.
  const onKeyboardClick = (e: React.MouseEvent<HTMLElement>) => {
    if (e.detail === 0) onPlace?.(spotAt(50, 50));
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const arrow = ARROWS[e.key];
    if (!arrow || !draft || draft.slide !== slide || !onPlace) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 2;
    onPlace(nudge(draft, arrow[0] * step, arrow[1] * step));
  };
  const draftHere = draft && draft.slide === slide ? draft : null;

  return (
    <>
      {onPlace ? (
        <button
          type="button"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            drag.current = null;
            setDrawing(null);
          }}
          onClick={onKeyboardClick}
          onKeyDown={onKeyDown}
          // An image's own drag (the browser's) would cancel the box being drawn.
          onDragStart={(e) => e.preventDefault()}
          aria-label={label}
          className={`absolute inset-0 block size-full cursor-crosshair select-none ${
            boxes ? "md:touch-none" : ""
          }`}
        >
          {content}
        </button>
      ) : (
        <div className="absolute inset-0">{content}</div>
      )}

      {here.map((p) =>
        isBox(p) ? (
          <span
            key={p.id}
            data-testid="note-box"
            className={`pointer-events-none absolute z-10 rounded-sm border-2 border-flash ${
              active === p.id ? "ring-4 ring-ink/30" : ""
            }`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, height: `${p.h}%` }}
          />
        ) : null,
      )}
      {here.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onPin?.(p.id)}
          aria-label={`${isBox(p) ? "Box" : "Pin"} ${p.n}`}
          className="absolute z-10 inline-flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center md:size-8"
          style={{ left: `${p.x}%`, top: `${p.y}%` }}
        >
          <span
            className={`inline-flex size-7.5 items-center justify-center rounded-full border-2 border-ink bg-flash text-small font-medium text-ink shadow ${
              active === p.id ? "ring-4 ring-ink/30" : ""
            }`}
          >
            {p.n}
          </span>
        </button>
      ))}
      {live && (
        <span
          data-testid="drawing-box"
          aria-hidden="true"
          className="pointer-events-none absolute z-10 border-2 border-dashed border-white bg-ink/10 outline outline-1 outline-ink/60"
          style={{
            left: `${live.x}%`,
            top: `${live.y}%`,
            width: `${live.w}%`,
            height: `${live.h}%`,
          }}
        />
      )}
      {!live && draftHere && isBox(draftHere) && (
        <span
          data-testid="draft-box"
          aria-hidden="true"
          className="pointer-events-none absolute z-10 border-2 border-dashed border-white bg-ink/10 outline outline-1 outline-ink/60"
          style={{
            left: `${draftHere.x}%`,
            top: `${draftHere.y}%`,
            width: `${draftHere.w}%`,
            height: `${draftHere.h}%`,
          }}
        />
      )}
      {!live && draftHere && !isBox(draftHere) && (
        <span
          data-testid="draft-pin"
          aria-hidden="true"
          className="pointer-events-none absolute z-10 inline-flex size-7.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-ink bg-flash/80 text-small font-medium text-ink"
          style={{ left: `${draftHere.x}%`, top: `${draftHere.y}%` }}
        >
          <Plus size={14} />
        </span>
      )}
    </>
  );
}

/**
 * One of the post's photos or videos in a view's cell (the cell sets the crop). With a PinLayer it carries the
 * notes of slide `index`: the slide's own box covers the cell, so the pins stay on the same spot in every view.
 */
export function Shot({
  media,
  index = 0,
  className = "",
  style,
  sound = "corner",
}: {
  /** All of the post's media (the slide count names the button). */
  media: PreviewMedia[];
  index?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Polish round: where a video's sound button goes ("top" on full-screen views). */
  sound?: "corner" | "top";
}) {
  const layer = usePinLayer();
  const m = media[index];
  // Polish round (16 Dec): videos start muted; the button turns the sound on for this shot only.
  const [muted, setMuted] = useState(true);
  const toggle = m?.type === "video" && m.url && (
    <SoundToggle muted={muted} onToggle={() => setMuted((v) => !v)} place={sound} />
  );
  if (!layer || !m)
    return (
      <div
        className={`${/\babsolute\b/.test(className) ? "" : "relative"} overflow-hidden ${className}`}
        style={style}
      >
        <MediaView media={m} className="size-full" muted={muted} />
        {toggle}
      </div>
    );
  const r = ratioOf(m);
  return (
    <div
      data-testid="pinned-media"
      className={`[container-type:size] relative overflow-hidden ${className}`}
      style={style}
    >
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        style={{ width: `max(100cqw, calc(100cqh * ${r}))`, aspectRatio: String(r) }}
      >
        <PinOverlay
          slide={index}
          label={noteLabel(index, media.length)}
          content={<MediaView media={m} className="size-full" muted={muted} />}
          pins={layer.pins}
          draft={layer.draft}
          onPlace={layer.onPlace}
          boxes={layer.boxes}
          active={layer.active}
          onPin={layer.onPin}
        />
      </div>
      {toggle}
    </div>
  );
}
