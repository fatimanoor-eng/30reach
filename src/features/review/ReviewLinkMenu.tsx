// Review page header (Part 2, 11 Dec): "Copy review link" copies the client's address for the open post's link
// (else the newest link). The ▾ next to it opens the link menu: which link, valid until (a date), Open as the
// client, Revoke, and New link (a new address; the old one stops working).
import { ChevronDown, Copy, ExternalLink } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useToast } from "../../components/toast-context";
import { usePopover } from "../../lib/usePopover";
import { type ReviewLink, reviewUrl, useNewToken, useUpdateLink } from "./review-api";
import { dateFromExpiry, expiryFromDate, linkState, validUntil } from "./review-share";

const MAX_DAYS = 90;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function ReviewLinkMenu({
  clientId,
  links,
  focusId,
}: {
  clientId: string;
  links: ReviewLink[];
  /** The open post's link. */
  focusId: string | null;
}) {
  const toast = useToast();
  const { open, toggle, close, wrapRef, triggerRef, panelId } = usePopover();
  const [picked, setPicked] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"revoke" | "renew" | null>(null);
  const update = useUpdateLink(clientId);
  const renew = useNewToken(clientId);
  const selectId = useId();
  // The date input's range: today to 90 days on (fixed while the menu is on screen).
  const [range] = useState(() => ({
    min: isoDay(Date.now()),
    max: isoDay(Date.now() + MAX_DAYS * 86_400_000),
  }));
  const dateId = useId();

  const link =
    links.find((l) => l.id === picked) ?? links.find((l) => l.id === focusId) ?? links[0] ?? null;
  const state = link ? linkState(link) : null;

  const copy = async (l: ReviewLink) => {
    if (linkState(l) !== "open") {
      toast.show({
        title: `“${l.name}” has ended. Make a new link in the menu first.`,
        pose: "error",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(reviewUrl(l.share_token));
      toast.show({ title: `Copied the review link for ${l.name}`, pose: "success" });
    } catch {
      toast.show({ title: "Couldn’t copy. Open the link from the menu instead.", pose: "error" });
    }
  };

  const fail = (e: Error) => toast.show({ title: e.message, pose: "error" });

  return (
    <div ref={wrapRef} className="relative flex">
      <Button
        variant="secondary"
        disabled={!link}
        onClick={() => link && void copy(link)}
        icon={<Copy size={16} aria-hidden="true" />}
        className="rounded-r-none"
      >
        Copy review link
      </Button>
      <button
        ref={triggerRef}
        type="button"
        disabled={!link}
        aria-label="Review link options"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        className="inline-flex min-h-11 w-11 items-center justify-center rounded-r-control border border-l-0 border-line bg-surface text-ink hover:bg-soft disabled:cursor-not-allowed disabled:opacity-40 md:min-h-10 md:w-10"
      >
        <ChevronDown size={16} aria-hidden="true" />
      </button>

      {open && link && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Review link"
          className="absolute top-full left-0 z-40 mt-1 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-xl"
        >
          {links.length > 1 && (
            <div>
              <label htmlFor={selectId} className="mb-1.5 block text-small font-medium">
                Link
              </label>
              <select
                id={selectId}
                value={link.id}
                onChange={(e) => setPicked(e.target.value)}
                className="min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body-sm outline-none focus:border-ink"
              >
                {links.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p className="text-small text-muted-strong" role="status">
            {links.length === 1 && <span className="font-medium text-ink">{link.name} · </span>}
            {state === "open"
              ? `Open · valid until ${validUntil(link.expires_at)}`
              : state === "revoked"
                ? "Revoked: the client can’t open it."
                : `Expired on ${validUntil(link.expires_at)}`}
          </p>
          {state === "open" && (
            <div>
              <label htmlFor={dateId} className="mb-1.5 block text-small font-medium">
                Valid until
              </label>
              <input
                id={dateId}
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
                className="min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body-sm outline-none focus:border-ink"
              />
            </div>
          )}
          <div className="flex flex-col gap-1">
            {state === "open" && (
              <a
                href={reviewUrl(link.share_token)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-body-sm hover:bg-soft md:min-h-9"
              >
                <ExternalLink size={14} aria-hidden="true" /> Open as the client
              </a>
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
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm === "revoke"}
        onClose={() => !update.isPending && setConfirm(null)}
        title="Revoke this link?"
        description={`The client can’t open “${link?.name ?? ""}” any more. Comments and approvals are kept, and “New link” makes a fresh address.`}
        confirmLabel="Revoke"
        busy={update.isPending}
        onConfirm={() =>
          link &&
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
          link &&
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
