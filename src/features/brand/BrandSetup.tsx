import { Check } from "lucide-react";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { type PhotoSource, readsInstagram } from "./brand-rules";
import { PhotoChoice } from "./PhotoChoice";
import { PostPreview } from "./PostPreview";
import { STARTER_LOOKS } from "./starter-looks";

/**
 * 18a Brand · not set up: two ways in, never a dead end. "Find the brand" (recommended) runs the scan (18b);
 * without a website it says where to add one. "Start with a simple look" opens 18f.
 */
export function BrandSetup({
  name,
  website,
  instagram,
  brandName,
  logoUrl,
  onSeeLooks,
  onFind,
  finding = false,
  photos,
  onPhotosChange,
}: {
  /** "Acme" in "Find Acme’s real brand". */
  name: string;
  website: string | null;
  instagram: string | null;
  brandName: string;
  logoUrl?: string | null;
  onSeeLooks: () => void;
  onFind: () => void;
  /** A scan is running for this client (the button shows it instead of starting another). */
  finding?: boolean;
  /** B5: photos from the website, Instagram or both. */
  photos: PhotoSource[];
  onPhotosChange: (next: PhotoSource[]) => void;
}) {
  const site = website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? null;
  const withInstagram = readsInstagram(instagram, photos);
  const reads = site
    ? withInstagram
      ? `Blip reads ${site} and @${instagram} on Instagram, then shows you what it found to check.`
      : `Blip reads ${site}, then shows you what it found to check.`
    : "Blip reads their website and Instagram, then shows you what it found to check.";
  // Decision 1 Dec: website + Instagram ≈ 3 credits; no Instagram handle → website only, 1 credit.
  const cost = withInstagram || !site ? "About 3 credits" : "About 1 credit";
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section
        aria-labelledby="brand-find"
        className="flex flex-col gap-5 rounded-card border-2 border-ink bg-surface p-6 md:p-8"
      >
        <div className="flex items-start gap-4">
          <BlipIdle still className="h-auto w-11 shrink-0" />
          <div>
            <p className="mono-label">Recommended</p>
            <h2 id="brand-find" className="mt-1 text-heading">
              Find {name}’s real brand
            </h2>
          </div>
        </div>
        <p className="text-body text-muted">{reads}</p>
        <ul className="flex flex-col gap-2.5">
          {[
            "Logo and colours",
            "Fonts (or the closest free match)",
            "Voice and words they use",
            "Photos to reuse",
            "How competitors look",
          ].map((item) => (
            <li key={item} className="flex items-center gap-2.5 text-body">
              <span
                aria-hidden="true"
                className="inline-flex size-4.5 items-center justify-center rounded-full bg-ink text-white"
              >
                <Check size={11} strokeWidth={3} />
              </span>
              {item}
            </li>
          ))}
        </ul>
        {site && <PhotoChoice value={photos} onChange={onPhotosChange} instagram={instagram} />}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
          <span id="brand-find-note" className="mono-label text-muted">
            {site ? cost : "Add their website in Client settings first"}
          </span>
          <Button disabled={!site || finding} onClick={onFind} aria-describedby="brand-find-note">
            {finding ? "Finding…" : "Find the brand"}
          </Button>
        </div>
      </section>

      <section
        aria-labelledby="brand-quick"
        className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 md:p-8"
      >
        <div>
          <p className="mono-label text-muted">Quick start</p>
          <h2 id="brand-quick" className="mt-1 text-heading">
            Start with a simple look
          </h2>
        </div>
        <p className="text-body text-muted">
          Pick a ready-made look and make posts right away. Swap in the real brand later.
        </p>
        <div className="grid grid-cols-4 gap-2.5">
          {STARTER_LOOKS.slice(0, 4).map((look) => (
            <PostPreview
              key={look.id}
              palette={look.palette}
              fonts={look.fonts}
              brandName={brandName}
              logoUrl={logoUrl}
              headline={look.headline}
              upper={look.upper}
              className="aspect-[104/128] rounded-control border border-line"
              label={`${look.name} look`}
            />
          ))}
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
          <span className="mono-label text-muted">{STARTER_LOOKS.length} looks · Free</span>
          <Button variant="secondary" onClick={onSeeLooks}>
            See all looks
          </Button>
        </div>
      </section>
    </div>
  );
}
