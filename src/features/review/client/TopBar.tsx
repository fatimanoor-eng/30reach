// Review v2, Round E (15 Dec 2026, Figma 23c / 23d / 23h / 23i / 23j): the client page's top bar.
//   Left    "breakthirty × obu.health": Breakthirty's wordmark and the client's wide logo (Client settings), else
//           the client's square logo and name.
//   Middle  "Week 4 · 28 Dec to 3 Jan", "Post 1 of 4" (or "All 4 reviewed") with prev / next and a segment per
//           post (black = on screen, green approved, red changes asked, grey to review).
//   Right   "Private link · until 8 Jan" and the reviewer's initials and name.
// Phones (23j): the logos centred with the initials on the right, then a row with prev / "Post 1 of 4 · 1 approved"
// and the segments / next.
import { ChevronLeft, ChevronRight, CircleHelp, Link2 } from "lucide-react";
import { Avatar } from "../../../components/Avatar";
import { BreakthirtyWordmark } from "../../../components/BreakthirtyWordmark";
import { initialsFor } from "../../../lib/auth/domain";
import { validUntil } from "../review-share";
import { TONE_BG, type Tone } from "./page-rules";

export type Brand = { name: string; logo: string | null; wordmark?: string | null };

/** "breakthirty × obu.health". */
export function BrandPair({ client, small = false }: { client: Brand | null; small?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <BreakthirtyWordmark className={`w-auto shrink-0 text-ink ${small ? "h-4" : "h-5"}`} />
      {client && (
        <>
          <span aria-hidden="true" className="text-small text-muted">
            ×
          </span>
          {client.wordmark ? (
            <img
              src={client.wordmark}
              alt={client.name}
              className={`w-auto max-w-40 min-w-0 object-contain ${small ? "h-4.5" : "h-5.5"}`}
            />
          ) : (
            <span className="flex min-w-0 items-center gap-2">
              {client.logo && (
                <img
                  src={client.logo}
                  alt=""
                  className={`shrink-0 rounded-[5px] object-contain ${small ? "size-5" : "size-6"}`}
                />
              )}
              <span className="truncate text-body-sm font-semibold">{client.name}</span>
            </span>
          )}
        </>
      )}
    </span>
  );
}

export type Progress = {
  /** "Week 4 · 28 Dec to 3 Jan" */
  week: string;
  /** "Post 1 of 4" · "All 4 reviewed" (phones add " · 1 approved") */
  label: string;
  tones: Tone[];
  onPrev?: () => void;
  onNext?: () => void;
};

function Segments({ tones, className = "" }: { tones: Tone[]; className?: string }) {
  return (
    <span aria-hidden="true" className={`flex gap-1 ${className}`}>
      {tones.map((tone, i) => (
        <span key={i} className={`h-1 min-w-3 flex-1 rounded-full ${TONE_BG[tone]}`} />
      ))}
    </span>
  );
}

function Arrow({
  side,
  onClick,
  phone = false,
}: {
  side: "prev" | "next";
  onClick?: () => void;
  phone?: boolean;
}) {
  const Icon = side === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={side === "prev" ? "Previous post" : "Next post"}
      className={`inline-flex shrink-0 items-center justify-center rounded-control text-ink hover:bg-soft disabled:opacity-30 ${
        phone ? "size-11" : "size-8 border border-line bg-surface"
      }`}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

export function ClientTopBar({
  client,
  progress,
  expiresAt,
  you,
  phone,
  onHelp,
}: {
  client: Brand | null;
  progress: Progress | null;
  expiresAt: string | null;
  /** The reviewer's name (typed on this device, else the one the team set). */
  you: string | null;
  phone: boolean;
  /** Polish round: "?" plays the guided tour again. */
  onHelp?: () => void;
}) {
  const help = onHelp && (
    <button
      type="button"
      onClick={onHelp}
      aria-label="Show how this page works"
      title="How this page works"
      data-testid="tour-replay"
      className={`inline-flex shrink-0 items-center justify-center rounded-control text-muted-strong hover:bg-soft hover:text-ink ${
        phone ? "size-11" : "size-9"
      }`}
    >
      <CircleHelp size={18} aria-hidden="true" />
    </button>
  );
  const avatar = you ? <Avatar initials={initialsFor(you, "")} tone="brand" size="md" /> : null;

  if (phone)
    return (
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="relative flex h-14 items-center justify-center px-4">
          {help && <span className="absolute left-1.5">{help}</span>}
          <BrandPair client={client} small />
          {avatar && (
            <span className="absolute right-4">
              {avatar}
              <span className="sr-only">{you}</span>
            </span>
          )}
        </div>
        {progress && (
          <nav aria-label="Posts" className="flex items-center gap-1 px-1 pb-2">
            <Arrow side="prev" onClick={progress.onPrev} phone />
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-body-sm font-medium" aria-live="polite">
                {progress.label}
              </p>
              <Segments tones={progress.tones} className="mx-auto mt-1.5 max-w-64" />
            </div>
            <Arrow side="next" onClick={progress.onNext} phone />
          </nav>
        )}
      </header>
    );

  return (
    <header className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-line bg-surface px-6">
      <BrandPair client={client} />
      {progress ? (
        <nav aria-label="Posts" className="flex items-center gap-3">
          <Arrow side="prev" onClick={progress.onPrev} />
          <div className="w-64 max-w-[30vw] text-center">
            <p className="truncate text-small text-muted">{progress.week}</p>
            <p className="text-body-sm font-medium" aria-live="polite">
              {progress.label}
            </p>
            <Segments tones={progress.tones} className="mt-1" />
          </div>
          <Arrow side="next" onClick={progress.onNext} />
        </nav>
      ) : (
        <span />
      )}
      <div className="flex items-center justify-end gap-4">
        {help}
        {expiresAt && (
          <span className="flex items-center gap-1.5 text-small text-muted">
            <Link2 size={14} aria-hidden="true" />
            Private link · until {validUntil(expiresAt)}
          </span>
        )}
        {avatar && you && (
          <span className="flex items-center gap-2 text-body-sm font-medium">
            {avatar}
            {you}
          </span>
        )}
      </div>
    </header>
  );
}
