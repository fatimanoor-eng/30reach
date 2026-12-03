import { ArrowRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { CloseButton } from "../../components/CloseButton";
import { Drawer } from "../../components/Drawer";
import { SegmentedControl } from "../../components/SegmentedControl";
import { useNativeModal } from "../../components/useNativeModal";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { type BrandAsset, useAssetUrls } from "./brand-api";
import {
  applyLabel,
  changeTitle,
  type Pending,
  type PendingChange,
  unchangedRows,
} from "./brand-rules";

type Choice = "keep" | "use";

/**
 * 18h Brand · what changed after a re-scan. Only the changes, side by side, each with Keep or Use new
 * (Use new is picked to start); the parts that didn't change are listed below them, quietly. Nothing is
 * overwritten until "Apply n changes"; "Keep everything" keeps the brand as it is. Posts already made keep
 * their old look. Dialog (620 px) from 768 px, a full-screen page on phones.
 */
export function WhatChangedDialog({
  open,
  onClose,
  pending,
  shortName,
  onApply,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  pending: Pending;
  shortName: string;
  /** The ids to use; [] = keep everything. */
  onApply: (use: string[]) => void;
  busy: boolean;
  error: string | null;
}) {
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const changes = pending.changes ?? [];
  const [choice, setChoice] = useState<Record<string, Choice>>(() =>
    Object.fromEntries(changes.map((c) => [c.id, "use" as Choice])),
  );
  const use = changes.filter((c) => choice[c.id] !== "keep").map((c) => c.id);
  const title = `${shortName}’s brand changed a little`;
  const site = pending.sources?.website ?? "their website";
  const description = `Scanned ${site} again${pending.steps?.photos === "done" ? " and Instagram" : ""}. Pick what to use.`;

  const body = (
    <>
      <ul
        aria-label="What changed"
        className="divide-y divide-line overflow-hidden rounded-tile border border-line"
      >
        {changes.map((c) => (
          <li
            key={c.id}
            className="grid gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[8.5rem_minmax(0,1fr)_auto] md:items-center"
          >
            <span className="text-body">{changeTitle(c)}</span>
            <Preview change={c} />
            <SegmentedControl
              label={`${changeTitle(c)}: keep or use new`}
              value={choice[c.id] ?? "use"}
              onChange={(v) => setChoice((s) => ({ ...s, [c.id]: v }))}
              options={[
                { value: "keep", label: "Keep" },
                { value: "use", label: "Use new" },
              ]}
              className="justify-self-start"
            />
          </li>
        ))}
        {unchangedRows(pending).map((r) => (
          <li
            key={r.id}
            className="grid gap-x-4 px-4 py-3 text-muted md:grid-cols-[8.5rem_minmax(0,1fr)]"
          >
            <span className="text-body">{r.title}</span>
            <span className="text-body-sm">{r.note}</span>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-3 text-small text-spark-text">
          {error}
        </p>
      )}
    </>
  );

  const footer = (
    <div className="flex flex-col gap-3 md:flex-row md:items-center">
      <p className="mono-label text-muted md:mr-auto">Posts already made keep their old look</p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => onApply([])} disabled={busy}>
          Keep everything
        </Button>
        {use.length > 0 && (
          <Button onClick={() => onApply(use)} disabled={busy}>
            {busy ? "Applying…" : applyLabel(use.length)}
          </Button>
        )}
      </div>
    </div>
  );

  if (!tabletUp)
    return (
      <Drawer
        open={open}
        onClose={() => !busy && onClose()}
        title={title}
        description={description}
        footer={footer}
      >
        {body}
      </Drawer>
    );
  return (
    <ChangesModal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      description={description}
    >
      {body}
      <div className="mt-5">{footer}</div>
    </ChangesModal>
  );
}

/** Old → new for one change. */
function Preview({ change: c }: { change: PendingChange }) {
  if (c.id === "logo") return <LogoPair change={c} />;
  if ("role" in c)
    return (
      <Pair
        old={c.old ? <Swatch hex={c.old} /> : <span className="text-body-sm text-muted">None</span>}
        next={<Swatch hex={c.new} />}
      />
    );
  if (c.id === "fonts")
    return (
      <Pair
        old={
          <span className="text-body-sm">
            {[c.old.heading?.family, c.old.body?.family].filter(Boolean).join(" · ") || "None"}
          </span>
        }
        next={
          <span className="text-body-sm">
            {c.new.heading.family} · {c.new.body.family}
          </span>
        }
      />
    );
  if (c.id === "voice") return <p className="line-clamp-2 text-body-sm">“{c.new.description}”</p>;
  if (c.id === "pillars")
    return <p className="text-body-sm">{c.new.map((p) => p.name).join(", ")}</p>;
  return (
    <span className="text-body-sm">
      {c.items.length} new {c.items.length === 1 ? "photo" : "photos"}
    </span>
  );
}

function Pair({ old, next }: { old: ReactNode; next: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="sr-only">Now:</span>
      {old}
      <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-muted" />
      <span className="sr-only">New:</span>
      {next}
    </span>
  );
}

function Swatch({ hex }: { hex: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="inline-block size-5 rounded-[4px] border border-line"
        style={{ background: hex }}
      />
      <span className="mono-label">{hex}</span>
    </span>
  );
}

function LogoPair({ change }: { change: Extract<PendingChange, { id: "logo" }> }) {
  const assets = [
    ...(change.old ? [change.old] : []),
    { bucket: "client-logos", path: change.path },
  ] as BrandAsset[];
  const urls = useAssetUrls(assets);
  const tile = (path: string | null, alt: string) => (
    <span className="inline-flex h-8 w-11 items-center justify-center overflow-hidden rounded-control border border-line bg-soft p-1">
      {path && urls.data?.get(path) ? (
        <img src={urls.data.get(path)} alt={alt} className="max-h-full max-w-full object-contain" />
      ) : (
        <span className="text-small text-muted">{path ? "" : "None"}</span>
      )}
    </span>
  );
  return (
    <Pair
      old={tile(change.old?.path ?? null, "The logo now")}
      next={tile(change.path, "The new logo")}
    />
  );
}

/** A centred 620 px dialog with Blip beside the title (18h). */
function ChangesModal({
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
  children: ReactNode;
}) {
  const titleId = useId();
  const descId = useId();
  const modal = useNativeModal(open, onClose);
  return (
    <dialog
      {...modal}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-155 overflow-y-auto rounded-dialog bg-surface text-ink shadow-xl"
    >
      <div className="p-7">
        <div className="mb-5 flex items-start gap-3">
          <BlipIdle still className="mt-0.5 h-auto w-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-card">
              {title}
            </h2>
            <p id={descId} className="text-body-sm text-muted">
              {description}
            </p>
          </div>
          <CloseButton onClick={onClose} className="-mt-2 -mr-2" />
        </div>
        {children}
      </div>
    </dialog>
  );
}
