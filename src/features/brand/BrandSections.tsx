import { FetchLogoButton } from "../clients/FetchLogoButton";
import { X } from "lucide-react";
import { useId, useState } from "react";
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

/** Photos & assets (18c; the 18i drawer): every photo with remove, upload, logos and Fetch logo again. */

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
  variant?: "text" | "button" | "primary";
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
    variant === "primary"
      ? "inline-flex min-h-11 items-center justify-center rounded-control bg-ink px-4 text-body-sm font-medium text-white hover:bg-ink/90 md:min-h-10"
      : variant === "button"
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
