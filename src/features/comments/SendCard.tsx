import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { useToast } from "../../components/toast-context";
import { initialsFor } from "../../lib/auth/domain";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { sendVisual, visualReviewsKey } from "../studio/review-api";
import { visualKey } from "../studio/studio-api";
import { cardReviewsKey, type ReviewKind, sendCard, sendLabel } from "./card-comments-api";
import { useMentionables } from "./use-mentionables";

const NOTE_MAX = 300;

/**
 * "Send for review" (Figma 20d): pick people, Approve or Just have a look, an optional note.
 * From 768 px a popover above the "Send to someone" button (render it inside a `relative` wrapper);
 * on phones a bottom sheet. They get a notification (email comes with N4).
 * Studio S4 (19j): the same popover for a post (`visualId`): "They see the visual, the caption and the
 * checks." A card with a visual attached sends both (one notification; the database does it).
 */
export function SendCard({
  open,
  onClose,
  cardId,
  visualId,
  initial = [],
  placement = "above",
}: {
  open: boolean;
  onClose: () => void;
  cardId?: string;
  visualId?: string;
  /** Tablet / desktop popover: above its button (card drawer footer), or below (a page header, S4). */
  placement?: "above" | "below";
  /** Ticked when it opens (the reviewer chip: the people already asked). */
  initial?: string[];
}) {
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const people = useMentionables();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(initial);
  const [kind, setKind] = useState<ReviewKind>("approve");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const kindId = useId();

  const names = people.filter((p) => picked.includes(p.id)).map((p) => p.label);
  const description = visualId
    ? "They see the visual, the caption and the checks."
    : "They get a notification.";
  const toggle = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const send = async () => {
    if (!picked.length || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (visualId) {
        await sendVisual(visualId, picked, kind, note);
        void queryClient.invalidateQueries({ queryKey: visualReviewsKey(visualId) });
        void queryClient.invalidateQueries({ queryKey: visualKey(visualId) });
      } else if (cardId) {
        await sendCard(cardId, picked, kind, note);
        void queryClient.invalidateQueries({ queryKey: cardReviewsKey(cardId) });
        // Its attached visual went too (In review).
        void queryClient.invalidateQueries({ queryKey: ["visuals"] });
      }
      toast.show({
        title: `Sent to ${names.length === 1 ? names[0] : `${names.length} people`}`,
        pose: "success",
      });
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  // Popover: Esc and a click outside close it.
  useEffect(() => {
    if (!open || !tabletUp) return;
    panelRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      // Its own button toggles it (a close here would reopen it on click).
      if (!panelRef.current?.contains(t) && !t.closest?.("[data-send-trigger]")) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, tabletUp, onClose]);

  const body = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="mono-label text-muted">Who</p>
        {people.length === 0 ? (
          <p className="text-small text-muted">No one else on the team has signed in yet.</p>
        ) : (
          <ul className="max-h-56 overflow-y-auto rounded-card border border-line">
            {people.map((p) => {
              const on = picked.includes(p.id);
              return (
                <li key={p.id} className="border-b border-line last:border-b-0">
                  <label
                    className={`flex min-h-12 cursor-pointer items-center gap-3 px-3.5 ${on ? "bg-bg" : ""}`}
                  >
                    <Avatar initials={initialsFor(p.name, p.email)} tone="user" size="md" />
                    <span className="flex-1 text-body-sm">{p.label}</span>
                    <Checkbox
                      checked={on}
                      size="lg"
                      onChange={() => toggle(p.id)}
                      aria-label={p.name}
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p id={kindId} className="mono-label text-muted">
          Ask them to
        </p>
        <div role="radiogroup" aria-labelledby={kindId} className="flex flex-wrap gap-2">
          {(
            [
              ["approve", "Approve"],
              ["look", "Just have a look"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => setKind(value)}
              className={`min-h-11 rounded-full border px-4 text-body-sm transition-colors md:min-h-9 ${
                kind === value
                  ? "border-ink bg-ink text-white"
                  : "border-line bg-surface hover:border-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <input
        type="text"
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void send()}
        placeholder="Add a note (optional)"
        aria-label="Note (optional)"
        className="min-h-11 rounded-control border border-line bg-surface px-3.5 text-body-sm outline-none placeholder:text-muted focus:border-ink"
      />
      {failed && (
        <p role="alert" className="text-small text-spark">
          Couldn’t send it. Check your connection and try again.
        </p>
      )}
    </div>
  );

  if (!tabletUp) {
    return (
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Send for review"
        description={description}
        primary={{
          label: busy ? "Sending…" : sendLabel(names),
          onClick: () => void send(),
          disabled: !picked.length || busy,
        }}
      >
        {body}
      </BottomSheet>
    );
  }

  if (!open) return null;
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={`absolute right-0 z-20 flex w-100 ${placement === "below" ? "top-full mt-2" : "bottom-full mb-2"} max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-dialog border border-line bg-surface p-5 text-left shadow-xl outline-none`}
    >
      <div>
        <h2 id={titleId} className="text-card">
          Send for review
        </h2>
        <p className="mt-1 text-small text-muted">{description}</p>
      </div>
      {body}
      <div className="flex items-center justify-end gap-2">
        <Button variant="text" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void send()} disabled={!picked.length || busy}>
          {busy ? "Sending…" : sendLabel(names)}
        </Button>
      </div>
    </div>
  );
}
