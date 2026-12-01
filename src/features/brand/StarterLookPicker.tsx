import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { useNativeModal } from "../../components/useNativeModal";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import type { StarterLookId } from "./brand-rules";
import { PostPreview } from "./PostPreview";
import { lookFontsLabel, STARTER_LOOKS, type StarterLook } from "./starter-looks";

/**
 * 18f Pick a starter look: six looks shown with the client's logo and name. A radio group: arrows move
 * (and pick), Enter uses the picked look. Dialog from 768 px (880 wide), a full-screen page on phones.
 */
export function StarterLookPicker({
  open,
  onClose,
  onUse,
  brandName,
  logoUrl,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onUse: (look: StarterLook) => void;
  brandName: string;
  logoUrl?: string | null;
  busy: boolean;
  error: string | null;
}) {
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [picked, setPicked] = useState<StarterLookId>("clean");
  const look = STARTER_LOOKS.find((l) => l.id === picked)!;
  const description = `Shown with ${brandName}’s logo and name. You can customise colours and fonts after.`;
  const grid = (
    <LookGrid
      picked={picked}
      onPick={setPicked}
      onUse={() => !busy && onUse(look)}
      brandName={brandName}
      logoUrl={logoUrl}
    />
  );
  const footer = (
    <div className="flex items-center justify-between gap-3">
      <span className="mono-label text-muted" aria-live="polite">
        {look.name} selected
      </span>
      <Button onClick={() => onUse(look)} disabled={busy}>
        {busy ? "Saving…" : "Use this look"}
      </Button>
    </div>
  );
  const alert = error && (
    <p role="alert" className="mt-4 text-small text-spark-text">
      {error}
    </p>
  );

  if (!tabletUp) {
    return (
      <Drawer
        open={open}
        onClose={onClose}
        title="Pick a starter look"
        description={description}
        footer={footer}
      >
        {grid}
        {alert}
      </Drawer>
    );
  }
  return (
    <WideDialog open={open} onClose={onClose} title="Pick a starter look" description={description}>
      {grid}
      {alert}
      <div className="mt-6">{footer}</div>
    </WideDialog>
  );
}

/** The six looks as a radio group (roving focus: one tab stop, arrows move by one or by a row). */
function LookGrid({
  picked,
  onPick,
  onUse,
  brandName,
  logoUrl,
}: {
  picked: StarterLookId;
  onPick: (id: StarterLookId) => void;
  onUse: () => void;
  brandName: string;
  logoUrl?: string | null;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const cols = useMediaQuery(MQ_TABLET_UP) ? 3 : 1;
  const move = (e: KeyboardEvent, i: number) => {
    const step =
      e.key === "ArrowRight"
        ? 1
        : e.key === "ArrowLeft"
          ? -1
          : e.key === "ArrowDown"
            ? cols
            : e.key === "ArrowUp"
              ? -cols
              : 0;
    if (e.key === "Enter") {
      e.preventDefault();
      onUse();
      return;
    }
    if (!step) return;
    e.preventDefault();
    const n = STARTER_LOOKS.length;
    const next = (i + step + n) % n;
    onPick(STARTER_LOOKS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Starter looks" className="grid gap-4 md:grid-cols-3">
      {STARTER_LOOKS.map((look, i) => {
        const on = look.id === picked;
        return (
          <button
            key={look.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(look.id)}
            onKeyDown={(e) => move(e, i)}
            className={`flex flex-col gap-2 rounded-card bg-surface p-2.5 pb-3 text-left transition-colors ${on ? "ring-2 ring-ink" : "border border-line hover:border-line-strong"}`}
          >
            <PostPreview
              palette={look.palette}
              fonts={look.fonts}
              brandName={brandName}
              logoUrl={logoUrl}
              headline={look.headline}
              upper={look.upper}
              className="aspect-[244/150] w-full rounded-control"
              label={`${look.name} look preview`}
            />
            <span className="flex items-center justify-between gap-2 px-1">
              <span className="text-body font-medium">{look.name}</span>
              <span
                aria-hidden="true"
                className="flex overflow-hidden rounded-[4px] border border-line"
              >
                {[look.palette[1], look.palette[0], look.palette[2]].map((s) => (
                  <span key={s.role} className="size-3.5" style={{ background: s.hex }} />
                ))}
              </span>
            </span>
            <span className="px-1 mono-label text-muted">{lookFontsLabel(look)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A centred 880 px dialog (the confirm Dialog is 440–520 px and has its own buttons). */
function WideDialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const titleId = useId();
  const descId = useId();
  const modal = useNativeModal(open, onClose);
  return (
    <dialog
      {...modal}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-220 overflow-y-auto rounded-dialog bg-surface text-ink shadow-xl"
    >
      <div className="p-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-heading">
              {title}
            </h2>
            <p id={descId} className="mt-1 text-body-sm text-muted">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 text-body-sm text-muted hover:text-ink md:min-h-8"
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
