// Brand page, refined (Figma 18i "Brand · refined (less text)", 4 Dec 2026): the bento tiles. Each shows the
// thing itself (chips, specimens, bars, palette strips, photos) with a mono label; long descriptions live in
// the Edit drawers (voice description, pillar descriptions, rule sources, the full Design DNA). At most one
// sentence per tile: the "sounds like" line and Blip's competitor line.
import { ArrowUpRight, Copy, Download, Pencil, Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { useToast } from "../../components/toast-context";
import type { ContentRule } from "../../lib/client-rules";
import type { Competitor } from "../../lib/useCompetitors";
import { saveFile } from "../studio/render/download";
import { type BrandAsset, useAssetUrls } from "./brand-api";
import type { Brand } from "./brand-rules";
import { shortLine, spacingSteps, specimens, styleChip, voiceQuote } from "./bento-rules";
import { CheckActions } from "./BrandCheck";
import { IconAction, Tile } from "./BrandTile";
import { type DesignDna, dnaErrorText, radiusLabel } from "./dna-api";
import { dnaFileName, dnaMarkdown } from "./dna-markdown";
import { fontStack } from "./fonts";
import {
  clientColours,
  clientPalette,
  headlineWords,
  lookLine,
  pillarLines,
  type PillarStat,
} from "./look-rules";
import type { LookState } from "./NextToCompetitors";

const pencil = <Pencil size={16} aria-hidden="true" />;

/** After a scan: Fix / Looks right in place of the Edit icon until the part is confirmed (18d). */
export type Check = { onConfirm: () => void; busy: boolean; canConfirm?: boolean } | null;

function editOrCheck(label: string, onEdit: () => void, check: Check) {
  return check ? (
    <CheckActions
      onFix={onEdit}
      onConfirm={check.onConfirm}
      busy={check.busy}
      canConfirm={check.canConfirm ?? true}
    />
  ) : (
    <IconAction label={label} icon={pencil} onClick={onEdit} />
  );
}

function Empty({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-body-sm text-muted">{text}</p>
      <Button variant="secondary" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

const chip = "rounded-full px-3 py-1 text-small";

// ───────────────────────────────────────────── Voice

export function VoiceTile({
  brand,
  onEdit,
  check,
  className = "",
}: {
  brand: Brand;
  onEdit: () => void;
  check: Check;
  className?: string;
}) {
  const v = brand.voice;
  const quote = voiceQuote(v);
  return (
    <Tile label="Voice" actions={editOrCheck("Edit voice", onEdit, check)} className={className}>
      {!v.description?.trim() ? (
        <Empty
          text="No voice yet. Studio needs it to write posts that sound like them."
          action="Add the voice"
          onAction={onEdit}
        />
      ) : (
        <div className="flex flex-col gap-5">
          {quote && (
            <blockquote className="text-card font-normal xl:text-heading">“{quote}”</blockquote>
          )}
          {(!!v.use?.length || !!v.avoid?.length) && (
            <div className="grid gap-4 md:grid-cols-2">
              <Words title="Use" words={v.use ?? []} tone="bg-soft text-ink" />
              <Words title="Avoid" words={v.avoid ?? []} tone="bg-spark-tint text-spark-text" />
            </div>
          )}
        </div>
      )}
    </Tile>
  );
}

function Words({ title, words, tone }: { title: string; words: string[]; tone: string }) {
  return (
    <div>
      <h3 className="mb-2 mono-label text-muted">{title}</h3>
      {words.length ? (
        <ul aria-label={`Words to ${title.toLowerCase()}`} className="flex flex-wrap gap-1.5">
          {words.map((w) => (
            <li key={w} className={`${chip} ${tone}`}>
              {w}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted">—</p>
      )}
    </div>
  );
}

// ───────────────────────────────────────────── Rules

export function RulesTile({
  rules,
  onEdit,
  onAdd,
  check,
  className = "",
}: {
  rules: ContentRule[];
  onEdit: () => void;
  onAdd: () => void;
  check: Check;
  className?: string;
}) {
  return (
    <Tile
      label="Rules"
      count={rules.length || undefined}
      actions={
        check ? (
          editOrCheck("Edit rules", onEdit, check)
        ) : (
          <>
            <IconAction
              label="Add rule"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={onAdd}
            />
            {rules.length > 0 && <IconAction label="Edit rules" icon={pencil} onClick={onEdit} />}
          </>
        )
      }
      className={className}
    >
      {rules.length ? (
        <ul className="flex flex-col gap-2.5">
          {rules.map((r) => (
            <li key={r.id} className="flex items-start gap-2.5 text-body-sm">
              <X size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-spark" />
              <span className="min-w-0">{r.rule}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty text="No rules yet." action="Add rule" onAction={onAdd} />
      )}
    </Tile>
  );
}

// ───────────────────────────────────────────── Design DNA

export function DnaTile({
  dna,
  brand,
  brandName,
  slug,
  onOpen,
  onWrite,
  writing,
  error,
  className = "",
}: {
  dna: DesignDna | null | undefined;
  brand: Brand;
  brandName: string;
  slug: string | undefined;
  /** The drawer: everything (layouts, do / don't, image style, their website) and Write again. */
  onOpen: () => void;
  onWrite: () => void;
  writing: boolean;
  error: unknown;
  className?: string;
}) {
  const toast = useToast();
  const md = () =>
    dna ? dnaMarkdown(dna, { brandName, palette: brand.palette, fonts: brand.fonts }) : "";
  const heading = brand.fonts.heading;
  const body = brand.fonts.body;
  return (
    <Tile
      label="Design DNA"
      actions={
        <>
          {dna && (
            <>
              <IconAction
                label="Copy as Markdown"
                icon={<Copy size={16} aria-hidden="true" />}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(md());
                    toast.show({ title: "Design DNA copied as Markdown", pose: "success" });
                  } catch {
                    toast.show({
                      title: "Couldn’t copy. Try Download .md instead.",
                      pose: "error",
                    });
                  }
                }}
              />
              <IconAction
                label="Download .md"
                icon={<Download size={16} aria-hidden="true" />}
                onClick={() => saveFile(md(), dnaFileName(slug), "text/markdown;charset=utf-8")}
              />
            </>
          )}
          <IconAction label="Open Design DNA" icon={pencil} onClick={onOpen} />
        </>
      }
      className={className}
    >
      {!dna ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body-sm text-muted">
            {writing
              ? "Blip’s reading their homepage…"
              : "Not written yet. Blip reads their homepage (free)."}
          </p>
          {!!error && !writing && (
            <p role="alert" className="text-body-sm text-spark-text">
              {dnaErrorText(error)}
            </p>
          )}
          <Button variant="secondary" onClick={onWrite} disabled={writing}>
            {writing ? "Writing…" : "Write Design DNA"}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6" aria-busy={writing}>
          <ul aria-label="Type scale" className="flex flex-wrap items-end gap-x-6 gap-y-3">
            {specimens(dna).map((s, i) => (
              <li key={s.role} className="flex flex-col gap-1">
                <span
                  aria-hidden="true"
                  style={{
                    fontFamily: fontStack((i === 0 || s.size >= 20 ? heading : body)?.family),
                    fontWeight: s.weight,
                    fontSize: `${Math.min(s.size, 64)}px`,
                    lineHeight: 1,
                  }}
                >
                  Aa
                </span>
                <span className="mono-label text-muted">{s.label}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="flex gap-1.5">
                {[dna.radii.small, dna.radii.large, 999].map((r, i) => (
                  <span
                    key={i}
                    className="block size-7 bg-soft"
                    style={{ borderRadius: Math.min(r, 14) }}
                  />
                ))}
              </span>
              <span className="mono-label text-muted">
                Corners
                <span className="sr-only">
                  : {radiusLabel(dna.radii.small)} / {radiusLabel(dna.radii.large)}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="flex items-center gap-1">
                {spacingSteps(dna.spacing.base).map((w, i) => (
                  <span
                    key={i}
                    className="block h-2 rounded-sm bg-ink"
                    style={{ width: Math.min(w, 32) }}
                  />
                ))}
              </span>
              <span className="mono-label text-muted">
                Spacing<span className="sr-only">: {dna.spacing.base} px base</span>
              </span>
            </span>
            {styleChip(dna) && <span className={`${chip} bg-soft`}>{styleChip(dna)}</span>}
          </div>
        </div>
      )}
    </Tile>
  );
}

// ───────────────────────────────────────────── Pillars

export function PillarsTile({
  brand,
  onEdit,
  check,
  stats,
  stale,
  onUpdate,
  updating,
  noPosts,
  className = "",
}: {
  brand: Brand;
  onEdit: () => void;
  check: Check;
  stats?: PillarStat[];
  stale: boolean;
  onUpdate: () => void;
  updating: boolean;
  noPosts: boolean;
  className?: string;
}) {
  const showStats = !!stats?.length && !stale;
  return (
    <Tile
      label="Pillars"
      actions={editOrCheck("Edit pillars", onEdit, check)}
      className={className}
    >
      {!brand.pillars.length ? (
        <Empty
          text={
            noPosts
              ? "They don’t post on Instagram yet. Add the topics they’ll post about."
              : "No pillars yet. Add the 3 to 5 topics they post about."
          }
          action="Add pillars"
          onAction={onEdit}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-4">
            {brand.pillars.map((p) => {
              const stat = showStats ? stats!.find((x) => x.id === p.id) : undefined;
              return (
                <li key={p.id}>
                  <p className="flex items-baseline justify-between gap-3 text-body-sm">
                    <span className="min-w-0 truncate">{p.name}</span>
                    {stat && (
                      <span
                        className="mono-label text-muted"
                        title={pillarLines(stat).wins ?? "No clear winner"}
                      >
                        {stat.share}%
                        <span className="sr-only">
                          {" "}
                          of competitors’ top posts. {pillarLines(stat).wins ?? "No clear winner"}
                        </span>
                      </span>
                    )}
                  </p>
                  {stat && (
                    <span
                      aria-hidden="true"
                      className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-soft"
                    >
                      <span
                        className="block h-full rounded-full bg-ink"
                        style={{ width: `${stat.share}%` }}
                      />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {stale && (
            <p className="text-small text-muted">
              Pillars changed since the comparison.{" "}
              <button
                type="button"
                onClick={onUpdate}
                disabled={updating}
                className="min-h-11 font-medium text-ink underline disabled:opacity-40 md:min-h-0"
              >
                {updating ? "Updating…" : "Update"}
              </button>
            </p>
          )}
        </div>
      )}
    </Tile>
  );
}

// ───────────────────────────────────────────── Photos & assets

export function PhotosTile({
  photos,
  onOpen,
  problem,
  upload,
  className = "",
}: {
  photos: BrandAsset[];
  /** The drawer: every photo (remove), upload, logos, fetch logo again. */
  onOpen: () => void;
  problem?: { text: string; onRetry?: () => void; retrying?: boolean; error?: string | null };
  /** The Upload control (a file input), used when there are no photos yet. */
  upload: ReactNode;
  className?: string;
}) {
  const urls = useAssetUrls(photos.slice(0, 6));
  return (
    <Tile
      label="Photos & assets"
      count={photos.length || undefined}
      actions={<IconAction label="Manage photos and logos" icon={pencil} onClick={onOpen} />}
      className={className}
    >
      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2 md:gap-3 xl:grid-cols-6">
          {photos.slice(0, 6).map((p, i) => (
            <li key={p.id} className="aspect-square overflow-hidden rounded-control bg-soft">
              {urls.data?.get(p.path) && (
                <img
                  src={urls.data.get(p.path)}
                  alt={p.alt ?? `Photo ${i + 1}`}
                  className="size-full object-cover"
                  loading="lazy"
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-dashed border-line-dash px-4 py-3">
          <p className="min-w-0 flex-1 text-body-sm text-muted">
            {problem?.text || "No photos yet."}
          </p>
          {upload}
          {problem?.onRetry && (
            <button
              type="button"
              onClick={problem.onRetry}
              disabled={problem.retrying}
              className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline disabled:opacity-40 md:min-h-8"
            >
              {problem.retrying ? "Trying…" : "Try again"}
            </button>
          )}
          {problem?.error && (
            <p role="alert" className="w-full text-small text-spark-text">
              {problem.error}
            </p>
          )}
        </div>
      )}
    </Tile>
  );
}

// ───────────────────────────────────────────── Next to competitors

export function CompetitorsTile({
  state,
  brand,
  shortName,
  competitors,
  onRetry,
  seeTheirPosts,
  className = "",
}: {
  state: LookState;
  brand: Brand;
  shortName: string;
  competitors: Competitor[];
  onRetry: () => void;
  seeTheirPosts: string;
  className?: string;
}) {
  let body: ReactNode;
  if (state.kind === "no_pull")
    body = (
      <p className="text-body-sm text-muted">
        After the first Refresh, Blip compares {shortName}’s look with competitors.
      </p>
    );
  else if (state.kind === "making")
    body = (
      <div aria-busy="true" aria-live="polite" className="flex flex-col gap-3">
        <p className="text-body-sm text-muted">Blip’s looking at their top posts…</p>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-7 animate-pulse rounded-control bg-soft motion-reduce:animate-none"
          />
        ))}
      </div>
    );
  else if (state.kind === "failed")
    body = (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-body-sm text-muted">
          {state.message}
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  else {
    const look = state.look;
    const rows = look.brands.filter((b) => b.key !== "client");
    const missing = competitors.filter((c) => !rows.some((r) => r.key === c.id));
    const nameOf = (id: string, fallback: string) => {
      const c = competitors.find((x) => x.id === id);
      return c?.short_name?.trim() || c?.name || fallback;
    };
    body = (
      <div className="flex flex-col gap-4">
        <ul aria-label="How each brand looks" className="flex flex-col gap-2.5">
          <Strip
            name={shortName}
            palette={clientPalette(brand)}
            line={lookLine(
              clientColours(brand),
              look.brands.find((b) => b.key === "client")?.style,
              headlineWords(brand),
            )}
            strong
          />
          {rows.map((r) => (
            <Strip
              key={r.key}
              name={nameOf(r.key, r.name)}
              palette={r.palette}
              line={lookLine(r.colours, r.style) || "Colours unclear"}
            />
          ))}
          {missing.map((c) => (
            <Strip
              key={c.id}
              name={c.short_name?.trim() || c.name}
              palette={[]}
              line="No pictures in the latest pull"
            />
          ))}
        </ul>
        {look.note && (
          <p className="flex items-start gap-2.5 text-body-sm">
            <BlipIdle still className="mt-0.5 h-auto w-5 shrink-0" />
            {shortLine(look.note, 140)}
          </p>
        )}
        {look.missing.length > 0 && (
          <p className="text-small text-muted">
            Blip couldn’t work out all of this.{" "}
            <button
              type="button"
              onClick={onRetry}
              className="min-h-11 font-medium text-ink underline md:min-h-0"
            >
              Try again
            </button>
          </p>
        )}
      </div>
    );
  }
  return (
    <Tile
      label="Next to competitors"
      actions={
        state.kind === "no_pull" ? undefined : (
          <IconAction
            label="See their posts"
            icon={<ArrowUpRight size={16} aria-hidden="true" />}
            to={seeTheirPosts}
          />
        )
      }
      className={className}
    >
      {body}
    </Tile>
  );
}

/** A brand and its colours; the style words ("navy + white · studio product shots") as a tooltip. */
function Strip({
  name,
  palette,
  line,
  strong = false,
}: {
  name: string;
  palette: string[];
  line: string;
  strong?: boolean;
}) {
  return (
    <li title={line} className="grid grid-cols-[minmax(0,6rem)_minmax(0,8rem)] items-center gap-3">
      <span className={`truncate text-body-sm ${strong ? "font-medium" : ""}`}>{name}</span>
      {palette.length ? (
        <span aria-hidden="true" className="flex h-6 overflow-hidden rounded-sm border border-line">
          {palette.slice(0, 4).map((hex) => (
            <span key={hex} className="flex-1" style={{ background: hex }} />
          ))}
        </span>
      ) : (
        <span className="mono-label text-muted">No pictures</span>
      )}
      <span className="sr-only">
        {line}
        {palette.length > 0 && `. Colours ${palette.join(", ")}`}
      </span>
    </li>
  );
}
