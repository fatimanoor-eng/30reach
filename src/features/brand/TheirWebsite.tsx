import { ExternalLink } from "lucide-react";
import { Card } from "../../components/Card";
import { formatShortDate } from "../../lib/format";
import { type BrandAsset, useAssetUrls } from "./brand-api";

/**
 * "Their website" (2 Dec, under Look): the client's homepage as the brand scan saw it, a style reference for
 * Studio later. A new scan replaces it. Shown only when there is one.
 */
export function TheirWebsite({ shot, website }: { shot: BrandAsset; website: string | null }) {
  const urls = useAssetUrls([shot]);
  const src = urls.data?.get(shot.path);
  const href = website ? (/^https?:\/\//.test(website) ? website : `https://${website}`) : null;
  const site = href?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return (
    <Card
      title="Their website"
      action={
        href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1 text-body-sm font-medium hover:underline md:min-h-8"
          >
            Open {site}
            <ExternalLink size={14} aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : undefined
      }
    >
      <p className="-mt-3 mb-4 text-small text-muted">
        Their homepage when Blip last looked, {formatShortDate(shot.created_at)}. Studio uses it as
        a style reference. Scroll to see the whole page.
      </p>
      {/* The whole page since the logo fix (2 Dec): scroll inside the frame. Older shots are one screen. */}
      <div
        tabIndex={0}
        role="region"
        aria-label={`${site ?? "Their"} homepage (scrolls)`}
        className="aspect-[16/10] max-w-180 overflow-y-auto overscroll-contain rounded-control border border-line bg-soft"
      >
        {src && (
          <img
            src={src}
            alt={`${site ?? "Their"} homepage, as Blip saw it`}
            className="block h-auto w-full"
            loading="lazy"
          />
        )}
      </div>
    </Card>
  );
}
