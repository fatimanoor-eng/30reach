import { useState } from "react";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Card } from "../../components/Card";
import { type Brand, type SamplePost, samplePosts } from "./brand-rules";
import { PostPreview } from "./PostPreview";

export function BrandInAction({
  brand,
  brandName,
  logoUrl,
  compact = false,
}: {
  brand: Brand;
  brandName: string;
  logoUrl?: string | null;
  /** M26: two tiles, no Shuffle. */
  compact?: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const [big, ...rest] = samplePosts(brand, turn);
  const preview = (s: SamplePost, className: string) => (
    <PostPreview
      key={`${s.kind}-${s.bgRole}-${s.headline}`}
      palette={brand.palette}
      fonts={brand.fonts}
      brandName={brandName}
      logoUrl={logoUrl}
      kind={s.kind}
      bgRole={s.bgRole}
      headline={s.headline}
      small={s.small}
      items={s.items}
      className={className}
    />
  );
  if (compact)
    return (
      <Card title="Brand in action">
        <div className="grid grid-cols-2 gap-2.5">
          {[big, rest[0]].map((s) => preview(s, "aspect-[4/5] rounded-control border border-line"))}
        </div>
      </Card>
    );
  return (
    <div className="flex flex-col gap-4">
      <Card
        title="Brand in action"
        action={
          <button
            type="button"
            onClick={() => setTurn((t) => t + 1)}
            className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
          >
            Shuffle
          </button>
        }
      >
        <p className="-mt-3 mb-4 text-small text-muted">Sample posts, updated as you edit.</p>
        <div aria-live="polite" className="flex flex-col gap-3">
          {preview(big, "aspect-[4/5] w-full rounded-control border border-line")}
          <div className="grid grid-cols-2 gap-3">
            {rest.map((s) => preview(s, "aspect-[4/5] rounded-control border border-line"))}
          </div>
        </div>
      </Card>
      <div className="flex items-center gap-3 rounded-card bg-soft/60 px-5 py-4">
        <BlipIdle still className="h-auto w-7 shrink-0" />
        <p className="text-body-sm">I write in this voice and check these rules on every post.</p>
      </div>
    </div>
  );
}
