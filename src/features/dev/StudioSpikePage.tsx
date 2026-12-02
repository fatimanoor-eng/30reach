import { useEffect, useMemo, useState } from "react";
import smartcrop from "smartcrop";
import { PageHeader } from "../../app/PageHeader";
import { useClient } from "../../lib/useClient";
import { useBrand } from "../brand/brand-api";
import { type BrandFonts, isSetUp } from "../brand/brand-rules";
import { useBrandFonts } from "../brand/fonts";
import { starterLook } from "../brand/starter-looks";
import { embeddedFonts, toDataUrl } from "../studio/render/export";
import { layoutVisual } from "../studio/render/layout";
import { canvasMeasure } from "../studio/render/measure";
import type { BrandKit, LayoutId, StyleId, Visual } from "../studio/render/spec";
import { toSvg } from "../studio/render/svg";
import { VisualSvg } from "../studio/render/VisualSvg";
import artDirector from "./spike/art-director.json";
import designCode from "./spike/design-code.json";
import breakfast from "./spike/flux-breakfast.jpg";
import desk from "./spike/flux-desk.jpg";
import kitchen from "./spike/flux-kitchen.jpg";
import morning from "./spike/flux-morning.jpg";
import shapes from "./spike/flux-shapes.jpg";
import walk from "./spike/flux-walk.jpg";

/** The six FLUX.1 schnell scenes (Workers AI, 2 Dec spike: ~173 neurons each, 1.5–4.5 s). */
const SCENES = [
  { id: "kitchen", src: kitchen, label: "Kitchen counter" },
  { id: "shapes", src: shapes, label: "Paper shapes" },
  { id: "morning", src: morning, label: "Morning bedroom" },
  { id: "walk", src: walk, label: "Park walk" },
  { id: "breakfast", src: breakfast, label: "Breakfast flat lay" },
  { id: "desk", src: desk, label: "Home desk" },
];

type CodePost = {
  model: string;
  id: string;
  brief: string;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  svg: string | null;
};

/**
 * DEV ONLY (/dev/studio-spike, not in production builds). Studio spike, 2 Dec 2026:
 *   1. FLUX backgrounds (Cloudflare Workers AI, free) behind our templates: as the photo, and full-bleed
 *      behind the Statement template with a brand-colour scrim.
 *   2. Design as code: Groq (gpt-oss-120b / 20b) wrote each post as SVG from the Design DNA; shown as
 *      images (scripts can't run, nothing loads from elsewhere) with the brand fonts embedded.
 *   3. Smart crop: the same scene cut to 4:5 and 9:16, centre crop vs smartcrop.
 *   4. Blip as art director: Groq picks a template, style, words and scene (JSON); our renderer draws it.
 */
export function StudioSpikePage() {
  const client = useClient();
  const brand = useBrand(client.data?.id);
  const name = client.data?.short_name?.trim() || client.data?.name || "Brand";
  const b = brand.data;
  const kit: BrandKit = useMemo(() => {
    const warm = starterLook("warm")!;
    const own = isSetUp(b) && b.fonts.heading && b.fonts.body && b.palette.length >= 2;
    return {
      name: name.length <= 12 ? name : name.split(" ")[0],
      palette: own ? b.palette : warm.palette,
      fonts: own ? (b.fonts as BrandFonts) : warm.fonts,
      logo: null,
      upper: own ? false : !!warm.upper,
    };
  }, [b, name]);
  const ready = useBrandFonts([kit.fonts.heading, kit.fonts.body]);

  return (
    <>
      <PageHeader
        title="Studio spike"
        crumbs={["Dev", "Studio spike"]}
        description={`FLUX backgrounds, design as code and smart crop, drawn with ${name}’s brand.`}
      />
      <div className="flex flex-col gap-10">
        <section aria-labelledby="flux">
          <h2 id="flux" className="mb-1 text-card">
            1 · FLUX backgrounds behind our templates
          </h2>
          <p className="mb-4 text-body-sm text-muted">
            FLUX.1 schnell on Workers AI, 1024 × 1024, 4 steps: ~173 of the 10,000 free neurons a
            day each. Left: as the photo. Right: full-bleed behind the Statement template.
          </p>
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {SCENES.map((s) => (
              <li key={s.id} className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <VisualSvg
                    visual={{
                      size: "4:5",
                      style: "light",
                      brand: kit,
                      slide: {
                        layout: "photo",
                        headline: "What your first consult looks like",
                        small: "Board-certified doctors, online",
                        photo: s.src,
                        index: 1,
                        total: 1,
                      },
                    }}
                    className="w-full overflow-hidden rounded-control border border-line"
                  />
                  <Backdrop kit={kit} src={s.src} ready={ready} />
                </div>
                <p className="mono-label text-muted">{s.label}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="code">
          <h2 id="code" className="mb-1 text-card">
            2 · Design as code (Groq writes the SVG from the Design DNA)
          </h2>
          <p className="mb-4 text-body-sm text-muted">
            One call per post, free. The photo slot gets the Breakfast scene.
          </p>
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {(designCode as CodePost[]).map((p) => (
              <li key={`${p.model}-${p.id}`} className="flex flex-col gap-2">
                <CodeSvg post={p} kit={kit} photo={breakfast} />
                <p className="mono-label text-muted">
                  {p.model.replace("openai/", "")} · {p.id} · {p.tokensIn} in + {p.tokensOut} out ·{" "}
                  {(p.ms / 1000).toFixed(1)} s
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="director">
          <h2 id="director" className="mb-1 text-card">
            4 · Blip as art director (Groq picks; our templates draw)
          </h2>
          <p className="mb-4 text-body-sm text-muted">
            Same briefs as 2. Groq returns template, style, words and scene as JSON; text is fitted
            by our renderer with the real fonts.
          </p>
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {(artDirector as DirectorPick[]).map((d) => (
              <li key={d.id} className="flex flex-col gap-2">
                <VisualSvg
                  className="w-full overflow-hidden rounded-control border border-line"
                  visual={{
                    size: "4:5",
                    style: d.pick.style,
                    brand: kit,
                    slide: {
                      layout: d.pick.layout,
                      headline: d.pick.headline,
                      small: d.pick.small,
                      number: d.pick.number || undefined,
                      items: d.pick.items.length ? d.pick.items : undefined,
                      photo: SCENES.find((x) => x.id === d.pick.scene)?.src ?? null,
                      index: 1,
                      total: 1,
                    },
                  }}
                />
                <p className="mono-label text-muted">
                  {d.pick.layout} · {d.pick.style} · scene {d.pick.scene} · {d.tokensIn} in +{" "}
                  {d.tokensOut} out · {(d.ms / 1000).toFixed(1)} s
                </p>
                <p className="text-small text-muted">{d.pick.why}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="crop">
          <h2 id="crop" className="mb-1 text-card">
            3 · Smart crop (smartcrop, MIT) vs centre crop
          </h2>
          <p className="mb-4 text-body-sm text-muted">
            The square scene cut to 4:5 and 9:16. Smartcrop looks for detail, skin and saturation.
          </p>
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {SCENES.slice(0, 3).map((s) => (
              <li key={s.id}>
                <CropCompare src={s.src} label={s.label} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** The Statement template with the scene full-bleed behind it and the brand background as a scrim. */
function Backdrop({ kit, src, ready }: { kit: BrandKit; src: string; ready: boolean }) {
  const svg = useMemo(() => {
    const v: Visual = {
      size: "4:5",
      style: "light",
      brand: kit,
      slide: { layout: "cover", headline: "You need a plan, not more willpower", small: "Swipe" },
    };
    const d = layoutVisual(v, canvasMeasure);
    const [bg, ...rest] = d.ops;
    const fill = bg && bg.t === "rect" ? bg.fill : "#FFFFFF";
    return toSvg({
      ...d,
      ops: [
        { t: "image", href: src, x: 0, y: 0, w: d.width, h: d.height, fit: "cover" },
        { t: "rect", x: 0, y: 0, w: d.width, h: d.height, fill, opacity: 0.62 },
        ...rest,
      ],
    });
    // ready: re-measure once the brand fonts load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, src, ready]);
  return (
    <div
      className="w-full overflow-hidden rounded-control border border-line [&>svg]:h-auto [&>svg]:w-full"
      role="img"
      aria-label="Statement template over the scene"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** An SVG a model wrote, as an image: fonts embedded, the {{photo}} slot filled with a data URL. */
function CodeSvg({ post, kit, photo }: { post: CodePost; kit: BrandKit; photo: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!post.svg) return;
      const [css, image] = await Promise.all([
        embeddedFonts([kit.fonts.heading, kit.fonts.body]),
        toDataUrl(photo),
      ]);
      const svg = post.svg
        .replace(/\{\{photo\}\}/g, image ?? "")
        .replace(/<svg([^>]*)>/, `<svg$1><style>${css}</style>`);
      if (live) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    })();
    return () => {
      live = false;
    };
  }, [post.svg, kit.fonts.heading, kit.fonts.body, photo]);
  if (!post.svg) return <p className="text-body-sm text-muted">No SVG came back for this one.</p>;
  return src ? (
    <img src={src} alt={post.brief} className="w-full rounded-control border border-line" />
  ) : (
    <div className="aspect-[4/5] w-full rounded-control border border-line bg-line/30" />
  );
}

type DirectorPick = {
  id: string;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  pick: {
    layout: LayoutId;
    style: StyleId;
    headline: string;
    small: string;
    number: string;
    items: string[];
    scene: string;
    why: string;
  };
};

type Box = { x: number; y: number; width: number; height: number };

function CropCompare({ src, label }: { src: string; label: string }) {
  const [crops, setCrops] = useState<Record<string, Box> | null>(null);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = async () => {
      const out: Record<string, Box> = {};
      for (const [k, w, h] of [
        ["4:5", 4, 5],
        ["9:16", 9, 16],
      ] as const) {
        const r = await smartcrop.crop(img, { width: w * 100, height: h * 100 });
        out[k] = r.topCrop;
      }
      if (live) setCrops(out);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  const side = 1024;
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-4 items-end gap-2">
        {(["4:5", "9:16"] as const).map((k) => {
          const [w, h] = k === "4:5" ? [4, 5] : [9, 16];
          const cw = Math.round((side * w) / h);
          const centre: Box = { x: (side - cw) / 2, y: 0, width: cw, height: side };
          return [
            <Cropped
              key={`${k}-c`}
              src={src}
              box={centre}
              aspect={`${w}/${h}`}
              label={`${k} centre`}
            />,
            <Cropped
              key={`${k}-s`}
              src={src}
              box={crops?.[k] ?? null}
              aspect={`${w}/${h}`}
              label={`${k} smart`}
            />,
          ];
        })}
      </div>
      <p className="mono-label text-muted">{label}</p>
    </div>
  );
}

function Cropped({
  src,
  box,
  aspect,
  label,
}: {
  src: string;
  box: Box | null;
  aspect: string;
  label: string;
}) {
  const side = 1024;
  return (
    <figure className="flex flex-col gap-1">
      <div
        className="w-full overflow-hidden rounded-control border border-line bg-line/30"
        style={{ aspectRatio: aspect }}
      >
        {box && (
          <svg
            viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
            className="block h-full w-full"
          >
            <image href={src} x={0} y={0} width={side} height={side} />
          </svg>
        )}
      </div>
      <figcaption className="mono-label text-muted">{label}</figcaption>
    </figure>
  );
}
