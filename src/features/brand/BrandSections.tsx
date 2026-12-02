import { FetchLogoButton } from "../clients/FetchLogoButton";
import { type PillarStat, pillarLines } from "./look-rules";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/Button";
import type { ContentRule } from "../../lib/client-rules";
import { plural } from "../../lib/format";
import { ImageCompressionError } from "../ideas/compress-image";
import {
  type BrandAsset,
  BrandError,
  MAX_PHOTOS,
  useAddAsset,
  useAssetUrls,
  useRemoveAsset,
} from "./brand-api";
import type { Brand } from "./brand-rules";
import { RuleMeta } from "./BrandEditors";

/** Section bodies, shared by the desktop cards (18c) and the phone section pages (M26). */

/**
 * The pillars; with B4's stats (18c) each also shows its share of competitors' top posts (a bar) and the
 * format that wins there. `stale`: the pillars changed since the stats were made.
 */
export function PillarsBody({
  brand,
  onEdit,
  stats,
  stale = false,
  onUpdate,
  updating = false,
  noPosts = false,
}: {
  brand: Brand;
  onEdit: () => void;
  stats?: PillarStat[];
  stale?: boolean;
  onUpdate?: () => void;
  updating?: boolean;
  /** 2 Dec order change: no Instagram account, so there are no posts to read pillars from. */
  noPosts?: boolean;
}) {
  if (!brand.pillars.length)
    return (
      <Empty
        text={
          noPosts
            ? "They don’t post on Instagram yet, so Blip can’t read pillars from posts. Add the 3 to 5 topics they’ll post about; Studio suggests posts for each."
            : "No pillars yet. Add the 3 to 5 topics they post about; Studio suggests posts for each."
        }
        action="Add pillars"
        onAction={onEdit}
      />
    );
  const showStats = !!stats?.length && !stale;
  return (
    <div className="flex flex-col gap-3">
      <ul>
        {brand.pillars.map((p) => {
          const stat = showStats ? stats!.find((x) => x.id === p.id) : undefined;
          const lines = pillarLines(stat);
          return (
            <li
              key={p.id}
              className="grid gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,1fr)_14rem_10rem] md:items-center"
            >
              <div className="min-w-0">
                <p className="text-body font-medium">{p.name}</p>
                {p.description && <p className="text-small text-muted">{p.description}</p>}
              </div>
              {stat && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <span
                      aria-hidden="true"
                      className="block h-1.5 w-35 overflow-hidden rounded-full bg-soft"
                    >
                      <span
                        className="block h-full rounded-full bg-ink"
                        style={{ width: `${stat.share}%` }}
                      />
                    </span>
                    <span className="mono-label text-muted">{lines.share}</span>
                  </div>
                  <span className="mono-label">{lines.wins ?? "No clear winner"}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {stale && onUpdate && (
        <p className="text-small text-muted">
          The pillars changed since Blip compared them with competitors.{" "}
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
  );
}

export function VoiceBody({ brand, onEdit }: { brand: Brand; onEdit: () => void }) {
  const v = brand.voice;
  if (!v.description?.trim())
    return (
      <Empty
        text="No voice yet. Studio needs it to write posts that sound like them."
        action="Add the voice"
        onAction={onEdit}
      />
    );
  return (
    <div className="flex flex-col gap-5">
      <p className="text-body md:text-card md:font-normal">{v.description}</p>
      {(!!v.use?.length || !!v.avoid?.length) && (
        <dl className="grid gap-4 md:grid-cols-2">
          <div>
            <dt className="mb-1 mono-label text-muted">Words we use</dt>
            <dd className="text-body">{v.use?.length ? v.use.join(", ") : "—"}</dd>
          </div>
          <div>
            <dt className="mb-1 mono-label text-muted">Words we avoid</dt>
            <dd className="text-body">{v.avoid?.length ? v.avoid.join(", ") : "—"}</dd>
          </div>
        </dl>
      )}
      {v.sample && (
        <figure className="border-l-2 border-ink pl-4">
          <figcaption className="mb-1 mono-label text-muted">Sounds like</figcaption>
          <blockquote className="text-body md:text-card md:font-normal">“{v.sample}”</blockquote>
        </figure>
      )}
    </div>
  );
}

export function RulesBody({
  rules,
  website,
  onAdd,
}: {
  rules: ContentRule[];
  website: string | null;
  onAdd: () => void;
}) {
  if (!rules.length)
    return (
      <Empty
        text="No rules yet. Add what posts must never say."
        action="Add rule"
        onAction={onAdd}
      />
    );
  return (
    <ul>
      {rules.map((r) => (
        <li key={r.id} className="border-t border-line py-3 first:border-t-0 first:pt-0">
          <p className="text-body font-medium">{r.rule}</p>
          <RuleMeta rule={r} website={website} />
        </li>
      ))}
    </ul>
  );
}

/** Photos & assets: their own images (Studio uses these first), upload and remove; logos are counted. */
export function AssetsBody({
  clientId,
  photos,
  logoCount,
  problem,
}: {
  clientId: string;
  photos: BrandAsset[];
  logoCount: number;
  /** 18g: why the scan found no photos, with its fix in place (Upload photos / Try again). */
  problem?: { text: string; onRetry?: () => void; retrying?: boolean; error?: string | null };
}) {
  const urls = useAssetUrls(photos);
  const remove = useRemoveAsset(clientId);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {photos.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2 md:grid-cols-5 md:gap-3">
          {photos.map((p, i) => (
            <li
              key={p.id}
              className="group relative aspect-square overflow-hidden rounded-control bg-soft"
            >
              {urls.data?.get(p.path) && (
                <img
                  src={urls.data.get(p.path)}
                  alt={p.alt ?? `Photo ${i + 1}`}
                  className="size-full object-cover"
                  loading="lazy"
                />
              )}
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                disabled={remove.isPending}
                onClick={() => {
                  setError(null);
                  remove.mutate(p, { onError: () => setError("Couldn’t remove that photo.") });
                }}
                className="absolute top-1 right-1 inline-flex size-8 items-center justify-center rounded-full bg-surface/90 text-ink opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : problem ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-dashed border-line-dash px-4 py-3">
          <p className="min-w-0 flex-1 text-body-sm text-muted">{problem.text}</p>
          <UploadPhotos clientId={clientId} count={0} label="Upload photos" />
          {problem.onRetry && (
            <button
              type="button"
              onClick={problem.onRetry}
              disabled={problem.retrying}
              className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline disabled:opacity-40 md:min-h-8"
            >
              {problem.retrying ? "Trying…" : "Try again"}
            </button>
          )}
          {problem.error && (
            <p role="alert" className="w-full text-small text-spark-text">
              {problem.error}
            </p>
          )}
        </div>
      ) : (
        <p className="text-body-sm text-muted">No photos yet. Upload their own images.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="mono-label text-muted">
          {plural(photos.length, "photo")} · {plural(logoCount, "logo")}
        </p>
        <FetchLogoButton clientId={clientId} />
      </div>
      {error && (
        <p role="alert" className="text-small text-spark-text">
          {error}
        </p>
      )}
    </div>
  );
}

/** "Upload" for photos: several files at once, one after another (each compressed first). */
export function UploadPhotos({
  clientId,
  count,
  variant = "text",
  label = "Upload",
}: {
  clientId: string;
  count: number;
  variant?: "text" | "button";
  label?: string;
}) {
  const add = useAddAsset(clientId);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const id = useId();
  const full = count >= MAX_PHOTOS;
  async function upload(files: File[]) {
    setState({ busy: true, error: null });
    let error: string | null = null;
    for (const file of files) {
      try {
        await add.mutateAsync({ kind: "photo", file });
      } catch (e) {
        error =
          e instanceof BrandError && e.code === "too_many_photos"
            ? `Up to ${MAX_PHOTOS} photos. Remove some first.`
            : e instanceof ImageCompressionError
              ? e.message
              : "Couldn’t upload a photo. Please try again.";
        if (e instanceof BrandError && e.code === "too_many_photos") break;
      }
    }
    setState({ busy: false, error });
  }
  const look =
    variant === "button"
      ? "inline-flex min-h-11 items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10"
      : "inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8";
  return (
    <div className="flex flex-col items-end gap-1">
      <label
        htmlFor={id}
        aria-disabled={full || state.busy || undefined}
        className={`${look} ${full || state.busy ? "pointer-events-none opacity-40" : "cursor-pointer"}`}
      >
        {state.busy ? "Uploading…" : label}
      </label>
      <input
        id={id}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        disabled={full || state.busy}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void upload(files);
        }}
      />
      {state.error && (
        <p role="alert" className="text-small text-spark-text">
          {state.error}
        </p>
      )}
    </div>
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
