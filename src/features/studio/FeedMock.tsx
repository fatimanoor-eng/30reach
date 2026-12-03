// Review flow (3 Dec 2026, no Figma frame yet: Figma catch-up): "In the feed". The post as it will look in a
// phone feed, for the person reviewing it: the profile row, the post (swipe through a carousel), the action
// icons and the caption under it. Built from VisualSvg (the same render as the editor and Download).
import { Bookmark, ChevronLeft, ChevronRight, Heart, MessageCircle, Send } from "lucide-react";
import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import { useClient } from "../../lib/useClient";
import { useAssetUrls, useBrandAssets } from "../brand/brand-api";
import { useLogoUrl } from "../clients/clients-api";
import { VisualSvg } from "./render/VisualSvg";
import { useSpecUrls } from "./studio-api";
import { toVisual, type VisualSpec } from "./visual-spec";

export function FeedMock({
  spec,
  caption,
  className = "",
}: {
  spec: VisualSpec;
  caption?: string | null;
  className?: string;
}) {
  const client = useClient();
  const name = client.data?.short_name?.trim() || client.data?.name || "";
  const assets = useBrandAssets(client.data?.id);
  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const logo = (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null;
  const urls = useSpecUrls([spec]);
  const [slide, setSlide] = useState(0);
  const last = spec.slides.length - 1;
  const at = Math.min(slide, last);
  const [startX, setStartX] = useState<number | null>(null);
  const text = caption?.trim();

  return (
    <figure
      aria-label="In the feed"
      className={`mx-auto w-full max-w-90 overflow-hidden rounded-sheet border-4 border-ink bg-surface shadow-sm ${className}`}
    >
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        {logo ? (
          <img
            src={logo}
            alt=""
            className="size-8 rounded-full border border-line object-contain"
          />
        ) : (
          <Avatar initials={initialsFor(name, "")} tone="user" size="md" />
        )}
        <span className="truncate text-body-sm font-medium">{name}</span>
      </div>
      <div
        className="relative touch-pan-y"
        onPointerDown={(e) => setStartX(e.clientX)}
        onPointerUp={(e) => {
          if (startX == null) return;
          const dx = e.clientX - startX;
          setStartX(null);
          if (dx < -40) setSlide(Math.min(last, at + 1));
          else if (dx > 40) setSlide(Math.max(0, at - 1));
        }}
      >
        <VisualSvg visual={toVisual(spec, at, urls.data)} className="block w-full" />
        {last > 0 && (
          <>
            <span className="absolute top-2.5 right-2.5 rounded-full bg-ink/70 px-2 py-0.5 text-small text-white">
              {at + 1}/{last + 1}
            </span>
            <button
              type="button"
              aria-label="Previous slide"
              disabled={at === 0}
              onClick={() => setSlide(at - 1)}
              className="absolute top-1/2 left-1 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 shadow-sm">
                <ChevronLeft size={16} aria-hidden="true" />
              </span>
            </button>
            <button
              type="button"
              aria-label="Next slide"
              disabled={at === last}
              onClick={() => setSlide(at + 1)}
              className="absolute top-1/2 right-1 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 shadow-sm">
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </button>
          </>
        )}
      </div>
      <div aria-hidden="true" className="flex items-center gap-3.5 px-3 pt-2.5 text-ink">
        <Heart size={20} />
        <MessageCircle size={20} />
        <Send size={20} />
        {last > 0 && (
          <span className="mx-auto flex gap-1">
            {spec.slides.map((_, i) => (
              <span
                key={i}
                className={`size-1.5 rounded-full ${i === at ? "bg-blue" : "bg-line"}`}
              />
            ))}
          </span>
        )}
        <Bookmark size={20} className="ml-auto" />
      </div>
      <figcaption className="px-3 pt-2 pb-4 text-body-sm">
        {text ? (
          <span className="line-clamp-4 break-words whitespace-pre-line">
            <span className="font-medium">{name}</span> {text}
          </span>
        ) : (
          <span className="text-muted">No caption yet. Add one on the calendar card.</span>
        )}
      </figcaption>
    </figure>
  );
}
