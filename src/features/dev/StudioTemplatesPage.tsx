import { useMemo, useState } from "react";
import { PageHeader } from "../../app/PageHeader";
import { Button } from "../../components/Button";
import { SegmentedControl } from "../../components/SegmentedControl";
import { TextField } from "../../components/TextField";
import { useClient } from "../../lib/useClient";
import { useLogoUrl } from "../clients/clients-api";
import { useAssetUrls, useBrand, useBrandAssets } from "../brand/brand-api";
import { type BrandFonts, isSetUp } from "../brand/brand-rules";
import { useBrandFonts } from "../brand/fonts";
import { starterLook } from "../brand/starter-looks";
import { renderPng } from "../studio/render/export";
import { drawingText, layoutVisual } from "../studio/render/layout";
import { canvasMeasure } from "../studio/render/measure";
import {
  type BrandKit,
  type LayoutId,
  LAYOUTS,
  SIZES,
  type SizeId,
  STYLES,
  type Visual,
} from "../studio/render/spec";
import { VisualSvg } from "../studio/render/VisualSvg";

const LAYOUT_NAME: Record<LayoutId, string> = {
  cover: "Statement",
  quote: "Myth / quote",
  number: "Big number",
  list: "Numbered list",
  photo: "Headline + photo",
  point: "Carousel slide",
};

/**
 * DEV ONLY (/dev/studio, not in production builds). Studio S1: every template × style at one size, drawn
 * with this client's brand (or the Warm starter look before it has one), text fitted with the real fonts.
 * Each tile downloads the same picture as a PNG, so the screen and the export can be compared.
 */
export function StudioTemplatesPage() {
  const client = useClient();
  const brand = useBrand(client.data?.id);
  const assets = useBrandAssets(client.data?.id);
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo");
  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const urls = useAssetUrls([...logos.slice(0, 1), ...photos.slice(0, 1)]);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const [size, setSize] = useState<SizeId>("4:5");
  const [headline, setHeadline] = useState("Myth vs fact: GLP-1 is a shortcut");
  const [small, setSmall] = useState("Swipe");
  const name = client.data?.short_name?.trim() || client.data?.name || "Brand";

  const logoUrl = (logos[0] && urls.data?.get(logos[0].path)) || clientLogo.data || null;
  const b = brand.data;
  const kit: BrandKit = (() => {
    const warm = starterLook("warm")!;
    const own = isSetUp(b) && b.fonts.heading && b.fonts.body && b.palette.length >= 2;
    return {
      name: name.toLowerCase().length <= 12 ? name : name.split(" ")[0],
      palette: own ? b.palette : warm.palette,
      fonts: own ? (b.fonts as BrandFonts) : warm.fonts,
      logo: logoUrl,
      upper: own ? false : !!warm.upper,
    };
  })();
  const photo = (photos[0] && urls.data?.get(photos[0].path)) || null;
  const fontsReady = useBrandFonts([kit.fonts.heading, kit.fonts.body]);

  return (
    <>
      <PageHeader
        title="Studio templates"
        crumbs={["Dev", "Studio templates"]}
        description={
          isSetUp(brand.data)
            ? `Drawn with ${name}’s brand. Text is fitted with the real fonts.`
            : `${name} has no brand yet: drawn with the Warm starter look.`
        }
      />
      <div className="mb-6 flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6">
        <SegmentedControl
          label="Size"
          value={size}
          onChange={setSize}
          options={(Object.keys(SIZES) as SizeId[]).map((id) => ({
            value: id,
            label: id === "doc" ? "Document" : id,
          }))}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label="Headline"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
          />
          <TextField label="Small text" value={small} onChange={(e) => setSmall(e.target.value)} />
        </div>
        <p className="mono-label text-muted">
          {SIZES[size].label} · {SIZES[size].w} × {SIZES[size].h} · {kit.fonts.heading.family} /{" "}
          {kit.fonts.body.family}
          {fontsReady ? "" : " · loading fonts…"}
        </p>
      </div>

      <div className="flex flex-col gap-8">
        {LAYOUTS.map((layout) => (
          <section key={layout} aria-labelledby={`layout-${layout}`}>
            <h2 id={`layout-${layout}`} className="mb-3 text-card">
              {LAYOUT_NAME[layout]}
            </h2>
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {STYLES.map((style) => (
                <Tile
                  key={style}
                  visual={{
                    size,
                    style,
                    brand: kit,
                    slide: {
                      layout,
                      headline,
                      small,
                      number: layout === "number" ? "12+" : undefined,
                      items: ["Hunger changes first", "Protein matters more", "Results take time"],
                      photo,
                      index: layout === "point" ? 2 : 1,
                      total: 5,
                    },
                  }}
                  ready={fontsReady}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function Tile({ visual, ready }: { visual: Visual; ready: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = useMemo(() => {
    if (!ready) return null;
    const d = layoutVisual(visual, canvasMeasure);
    return { fits: d.fits, smallest: d.smallestText, text: drawingText(d) };
  }, [visual, ready]);
  const name = `${visual.slide.layout}-${visual.style}-${visual.size.replace(":", "x")}`;

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const png = await renderPng(visual, canvasMeasure, info?.text);
      const url = URL.createObjectURL(png);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Couldn’t make the PNG.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2">
      <VisualSvg visual={visual} className="rounded-control border border-line" />
      <div className="flex items-center justify-between gap-3">
        <span className="mono-label text-muted">
          {visual.style}
          {info && ` · ${info.fits ? "fits" : "doesn’t fit"} · smallest ${info.smallest}px`}
        </span>
        <Button variant="secondary" onClick={() => void download()} disabled={busy || !ready}>
          {busy ? "Making…" : "PNG"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-small text-spark-text">
          {error}
        </p>
      )}
    </li>
  );
}
