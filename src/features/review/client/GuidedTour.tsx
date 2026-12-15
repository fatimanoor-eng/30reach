// Polish round (16 Dec 2026): the client's first-time tour. After the intro, a few small cards point at the real
// page: the platform tabs, the phone (click a spot or drag a box for a note), opening a phone big, and Approve / Ask
// for changes. Next / Back / Skip; Esc skips. Once per link on this device; the "?" in the top bar plays it again.
// Each step points at an element marked data-tour="…"; a step whose element isn't on screen is left out (a post
// with one platform has no tabs). Phones and tablets get the same steps in their own words and layout.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { placeTourCard } from "./page-rules";

type Step = { anchor: string; title: string; wide: string; phone: string };

const STEPS: Step[] = [
  {
    anchor: "platforms",
    title: "One tab per platform",
    wide: "Each platform has its own version. Switch tabs to see each one, and approve them one by one or all at once.",
    phone: "Each platform has its own version. Switch here to see each one.",
  },
  {
    anchor: "phone",
    title: "Leave a note on the post",
    wide: "Click a spot, or drag a box, right on the phone. Your note appears on the right.",
    phone: "Tap a spot on the post to leave a note right there.",
  },
  {
    anchor: "open",
    title: "Open any phone big",
    wide: "Click a phone to see it full size. You can switch views and leave notes there too.",
    phone: "See the post in the feed, on the profile, or opened.",
  },
  {
    anchor: "decide",
    title: "Approve or ask for changes",
    wide: "When you’re happy, approve. If something should change, ask for changes and say what.",
    phone: "When you’re happy, approve. If something should change, ask for changes and say what.",
  },
];

/** The first element marked for a step that is on screen (not hidden by the layout). */
function find(anchor: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${anchor}"]`))
    if (el.getClientRects().length && el.offsetWidth > 0) return el;
  return null;
}

export function GuidedTour({
  open,
  phone,
  onClose,
}: {
  open: boolean;
  /** Phones and tablets: their words, and the element scrolled into view. */
  phone: boolean;
  /** Finished or skipped. */
  onClose: () => void;
}) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const before = useRef<Element | null>(null);

  // Opening: the steps whose element is on screen, from the first.
  useEffect(() => {
    if (!open) return;
    // After the intro's dialog has fully closed (its exit animation ends with close(), which hands
    // focus back to the page) and the page has laid out.
    let t = 0;
    const start = () => {
      if (document.querySelector("dialog[open]")) {
        t = window.setTimeout(start, 60);
        return;
      }
      before.current = document.activeElement;
      const here = STEPS.filter((s) => find(s.anchor));
      if (!here.length) onClose();
      setSteps(here);
      setAt(0);
    };
    t = window.setTimeout(start, 60);
    return () => window.clearTimeout(t);
  }, [open, onClose]);

  const step = open ? steps[at] : undefined;

  const measure = useCallback(() => {
    if (!step) return;
    const el = find(step.anchor);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setRect(r);
    const c = card.current;
    if (c)
      setCardPos(
        placeTourCard(
          { top: r.top, left: r.left, width: r.width, height: r.height },
          { width: c.offsetWidth, height: c.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
  }, [step]);

  // Each step: bring its element into view, then place the card and move focus to it.
  useLayoutEffect(() => {
    if (!step) return;
    const el = find(step.anchor);
    el?.scrollIntoView({ block: phone ? "center" : "nearest", inline: "nearest" });
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [step, phone, measure]);

  // Focus moves to the card once it is placed (it stays hidden until then, and hidden can't take focus).
  const placed = cardPos !== null;
  useEffect(() => {
    if (step && placed) card.current?.focus({ preventScroll: true });
  }, [step, placed]);

  useEffect(() => {
    if (!step) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, measure]);

  const close = () => {
    setSteps([]);
    setRect(null);
    setCardPos(null);
    onClose();
    if (before.current instanceof HTMLElement) before.current.focus();
  };

  if (!step) return null;
  const last = at === steps.length - 1;
  const pad = 6;

  return (
    <div data-testid="guided-tour" className="fixed inset-0 z-50">
      {/* Clicks around the card do nothing; the page waits until the tour ends. */}
      <div className="absolute inset-0" aria-hidden="true" />
      {rect && (
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          className="pointer-events-none fixed rounded-card ring-2 ring-flash transition-all duration-200 motion-reduce:transition-none"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.45)",
          }}
        />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
          // Keep focus in the card while the tour is on.
          if (e.key === "Tab") {
            const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
            if (!items.length) return;
            const first = items[0];
            const lastItem = items[items.length - 1];
            if (
              e.shiftKey &&
              (document.activeElement === first || document.activeElement === e.currentTarget)
            ) {
              e.preventDefault();
              lastItem.focus();
            } else if (!e.shiftKey && document.activeElement === lastItem) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
        style={cardPos ? { top: cardPos.top, left: cardPos.left } : { visibility: "hidden" }}
        className="fixed w-[min(20rem,calc(100vw-1.5rem))] rounded-card border border-line bg-surface p-4 shadow-lg outline-none"
      >
        <p className="font-mono text-small text-muted-strong">
          {at + 1} of {steps.length}
        </p>
        <h2 id="tour-title" className="mt-1 text-card">
          {step.title}
        </h2>
        <p id="tour-text" className="mt-1.5 text-body-sm text-muted-strong">
          {phone ? step.phone : step.wide}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="text" onClick={close}>
            Skip
          </Button>
          <span className="flex gap-2">
            {at > 0 && (
              <Button variant="secondary" onClick={() => setAt((i) => i - 1)}>
                Back
              </Button>
            )}
            <Button onClick={() => (last ? close() : setAt((i) => i + 1))}>
              {last ? "Done" : "Next"}
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}
