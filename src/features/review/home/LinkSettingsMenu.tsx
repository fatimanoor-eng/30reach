// A link's settings (Figma 24b sliders button, 14 Dec 2026): its name, the client reviewer's name, valid until,
// New link (a new address; the old one stops working) and Revoke. Replaces Part 2's "Copy review link ▾" menu.
// Round C (15 Dec): with the client, "Send again" starts the next client round (Q3: after they asked for changes).
import { SlidersHorizontal } from "lucide-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useToast } from "../../../components/toast-context";
import { useAnchoredPanel } from "../../../lib/anchored-panel";
import { usePopover } from "../../../lib/usePopover";
import { type ReviewLink, useNewToken, useUpdateLink } from "../review-api";
import { cleanName, dateFromExpiry, expiryFromDate, linkState, validUntil } from "../review-share";
import { lookOf, ordinal } from "../round-rules";
import { useCopyLink } from "./copy-link";

const MAX_DAYS = 90;
const NAME_MAX = 80;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const FIELD =
  "min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body-sm outline-none focus:border-ink md:min-h-10";

export function LinkSettingsMenu({
  clientId,
  link,
  sendAgain,
  onDelete,
}: {
  clientId: string;
  link: ReviewLink;
  /** Polish round: "Delete link…" (the page asks first, with how many posts go). */
  onDelete?: () => void;
  /** In a client round: "Send again for a 2nd look" opens the send dialog (`next`: the next round's number). */
  sendAgain?: { next: number; onClick: () => void } | null;
}) {
  const toast = useToast();
  const copy = useCopyLink();
  const { open, toggle, close, wrapRef, triggerRef, panelId } = usePopover();
  // 17 Dec: in the top layer, beside the button, flipped up when there's no room below.
  const panel = useRef<HTMLDivElement>(null);
  useAnchoredPanel(open, triggerRef, panel, { align: "end" });
  const [confirm, setConfirm] = useState<"revoke" | "renew" | null>(null);
  const update = useUpdateLink(clientId);
  const renew = useNewToken(clientId);
  const ids = { name: useId(), reviewer: useId(), date: useId(), reviewerNote: useId() };
  // The date input's range: today to 90 days on (fixed while the menu is on screen).
  const [range] = useState(() => ({
    min: isoDay(Date.now()),
    max: isoDay(Date.now() + MAX_DAYS * 86_400_000),
  }));
  const state = linkState(link);

  const fail = (e: Error) => toast.show({ title: e.message, pose: "error" });

  // The fields are uncontrolled: the panel is drawn fresh each time it opens, with what's saved. A blur (or
  // Enter) saves; an empty or unchanged value puts the saved one back.
  const saveName = (input: HTMLInputElement) => {
    const next = input.value.trim().replace(/\s+/g, " ");
    if (!next || next === link.name) {
      input.value = link.name;
      return;
    }
    update.mutate(
      { id: link.id, name: next },
      {
        onSuccess: (l) => toast.show({ title: `Renamed to ${l.name}`, pose: "success" }),
        onError: (e) => {
          input.value = link.name;
          fail(e);
        },
      },
    );
  };
  const saveReviewer = (input: HTMLInputElement) => {
    const next = cleanName(input.value) || null;
    input.value = next ?? "";
    if (next === (link.reviewer_name ?? null)) return;
    update.mutate(
      { id: link.id, reviewer_name: next },
      {
        onSuccess: (l) =>
          toast.show({
            title: l.reviewer_name ? `Reviewer: ${l.reviewer_name}` : "Reviewer name removed",
            pose: "success",
          }),
        onError: (e) => {
          input.value = link.reviewer_name ?? "";
          fail(e);
        },
      },
    );
  };
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <div ref={wrapRef} className="relative flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Link settings"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        className="inline-flex size-11 items-center justify-center rounded-control border border-line bg-surface text-ink hover:bg-soft md:size-10"
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={panel}
          id={panelId}
          popover="manual"
          role="dialog"
          aria-label="Link settings"
          className="fixed z-40 m-0 flex w-80 max-w-[calc(100vw-1rem)] flex-col gap-4 rounded-card border border-line bg-surface p-4 text-ink shadow-xl"
        >
          <div>
            <label htmlFor={ids.name} className="mb-1.5 block text-small font-medium">
              Name
            </label>
            <input
              id={ids.name}
              defaultValue={link.name}
              maxLength={NAME_MAX}
              onBlur={(e) => saveName(e.currentTarget)}
              onKeyDown={onEnter}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor={ids.reviewer} className="mb-1.5 block text-small font-medium">
              Reviewer name
            </label>
            <input
              id={ids.reviewer}
              defaultValue={link.reviewer_name ?? ""}
              maxLength={60}
              placeholder="e.g. Doug"
              aria-describedby={ids.reviewerNote}
              onBlur={(e) => saveReviewer(e.currentTarget)}
              onKeyDown={onEnter}
              className={`${FIELD} placeholder:text-muted`}
            />
            <p id={ids.reviewerNote} className="mt-1.5 text-small text-muted">
              Who looks at this link for the client. New links start with it.
            </p>
          </div>
          <p className="text-small text-muted-strong" role="status">
            {state === "open"
              ? `Open · valid until ${validUntil(link.expires_at)}`
              : state === "revoked"
                ? "Revoked: the client can’t open it."
                : `Expired on ${validUntil(link.expires_at)}`}
          </p>
          {state === "open" && (
            <div>
              <label htmlFor={ids.date} className="mb-1.5 block text-small font-medium">
                Valid until
              </label>
              <input
                id={ids.date}
                type="date"
                value={dateFromExpiry(link.expires_at)}
                min={range.min}
                max={range.max}
                onChange={(e) => {
                  const expires_at = expiryFromDate(e.target.value);
                  if (expires_at)
                    update.mutate(
                      { id: link.id, expires_at },
                      {
                        onSuccess: (l) =>
                          toast.show({
                            title: `Valid until ${validUntil(l.expires_at)}`,
                            pose: "success",
                          }),
                        onError: fail,
                      },
                    );
                }}
                className={FIELD}
              />
            </div>
          )}
          <div className="flex flex-col gap-1">
            {sendAgain && state === "open" && (
              <button
                type="button"
                onClick={() => {
                  close();
                  sendAgain.onClick();
                }}
                className="inline-flex min-h-11 items-center rounded-control px-2 text-left text-body-sm hover:bg-soft md:min-h-9"
              >
                {`Send again for a ${ordinal(lookOf({ number: sendAgain.next }))} look`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirm("renew")}
              className="inline-flex min-h-11 items-center rounded-control px-2 text-left text-body-sm hover:bg-soft md:min-h-9"
            >
              New link
            </button>
            {state === "open" && (
              <button
                type="button"
                onClick={() => setConfirm("revoke")}
                className="inline-flex min-h-11 items-center rounded-control px-2 text-left text-body-sm text-spark-text hover:bg-soft md:min-h-9"
              >
                Revoke
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  close();
                  onDelete();
                }}
                className="inline-flex min-h-11 items-center rounded-control px-2 text-left text-body-sm text-spark-text hover:bg-soft md:min-h-9"
              >
                Delete link…
              </button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm === "revoke"}
        onClose={() => !update.isPending && setConfirm(null)}
        title="Revoke this link?"
        description={`The client can’t open “${link.name}” any more. Comments and approvals are kept, and “New link” makes a fresh address.`}
        confirmLabel="Revoke"
        busy={update.isPending}
        onConfirm={() =>
          update.mutate(
            { id: link.id, revoked_at: new Date().toISOString() },
            {
              onSuccess: () => {
                setConfirm(null);
                close();
                toast.show({ title: `Revoked “${link.name}”`, pose: "success" });
              },
              onError: (e) => {
                setConfirm(null);
                fail(e);
              },
            },
          )
        }
      />
      <ConfirmDialog
        open={confirm === "renew"}
        onClose={() => !renew.isPending && setConfirm(null)}
        title="Make a new link?"
        description="The old address stops working at once. The new one is valid for 30 days and is copied for you."
        confirmLabel="Make new link"
        busy={renew.isPending}
        onConfirm={() =>
          renew.mutate(link.id, {
            onSuccess: (row) => {
              setConfirm(null);
              close();
              void copy({ ...link, ...row });
            },
            onError: (e) => {
              setConfirm(null);
              fail(e);
            },
          })
        }
      />
    </div>
  );
}
