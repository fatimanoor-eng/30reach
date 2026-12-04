import { Copy, Download } from "lucide-react";
import { Button } from "../../components/Button";
import { useToast } from "../../components/toast-context";
import { useClient } from "../../lib/useClient";
import { saveFile } from "../studio/render/download";
import type { Brand } from "./brand-rules";
import { type DesignDna, dnaErrorText, radiusLabel, roleLine } from "./dna-api";
import { dnaFileName, dnaMarkdown } from "./dna-markdown";

/**
 * Design DNA (2 Dec 2026, item 6): the brand's design rules beyond colours and fonts. Built from the Brand
 * page's own patterns (mono labels, a definition grid, ruled lists) — there's no Figma frame for it yet.
 * The type scale shows each role in the brand's heading / body font at a capped size.
 */
export function DesignDnaBody({
  dna,
  brand,
  onWrite,
  writing,
  error,
}: {
  dna: DesignDna | null | undefined;
  brand: Brand;
  onWrite: () => void;
  writing: boolean;
  error: unknown;
}) {
  if (!dna)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-body-sm text-muted">
          {writing
            ? "Blip’s reading their homepage: type sizes, spacing, corners and how pages are laid out…"
            : "Not written yet. Blip reads their homepage (free) and writes the design rules Studio follows: type scale, spacing, corners, layouts, do and don’t, and the image style."}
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
    );

  const heading = brand.fonts.heading?.family;
  const body = brand.fonts.body?.family;
  return (
    <div className="flex flex-col gap-5" aria-busy={writing}>
      <p className="text-body md:text-card md:font-normal">{dna.summary}</p>

      <section aria-label="Type scale">
        <h3 className="mb-2 mono-label text-muted">Type scale</h3>
        <ul>
          {dna.type.scale.map((s) => (
            <li
              key={s.role}
              className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0 md:flex-row md:items-baseline md:gap-4"
            >
              <span
                className="min-w-0 flex-1 truncate"
                style={{
                  fontFamily: s.size >= 20 ? heading : body,
                  fontSize: `${Math.min(s.size, 40)}px`,
                  fontWeight: s.weight,
                  lineHeight: 1.15,
                  textTransform: s.case === "upper" ? "uppercase" : undefined,
                  letterSpacing:
                    s.tracking === "tight"
                      ? "-0.02em"
                      : s.tracking === "wide"
                        ? "0.08em"
                        : undefined,
                }}
              >
                {s.role}
              </span>
              <span className="mono-label text-muted">{roleLine(s)}</span>
            </li>
          ))}
        </ul>
        {dna.type.hierarchy && <p className="mt-2 text-body-sm text-muted">{dna.type.hierarchy}</p>}
      </section>

      <dl className="grid gap-4 md:grid-cols-2">
        <div>
          <dt className="mb-1 mono-label text-muted">Spacing</dt>
          <dd className="text-body">
            {dna.spacing.base} px base. {dna.spacing.rhythm}
          </dd>
        </div>
        <div>
          <dt className="mb-1 mono-label text-muted">Corners</dt>
          <dd className="flex items-center gap-3 text-body">
            <span aria-hidden="true" className="flex shrink-0 gap-1.5">
              {[dna.radii.small, dna.radii.large].map((r, i) => (
                <span
                  key={i}
                  className="block size-6 border-2 border-ink"
                  style={{ borderRadius: Math.min(r, 12) }}
                />
              ))}
            </span>
            <span>
              {radiusLabel(dna.radii.small)} / {radiusLabel(dna.radii.large)}
              {dna.radii.style ? ` · ${dna.radii.style}` : ""}
            </span>
          </dd>
        </div>
      </dl>

      {!!dna.composition.length && (
        <section aria-label="Layouts">
          <h3 className="mb-1 mono-label text-muted">Layouts</h3>
          <ul className="list-disc pl-5 text-body">
            {dna.composition.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      )}

      <dl className="grid gap-4 md:grid-cols-2">
        <div>
          <dt className="mb-1 mono-label text-muted">Do</dt>
          <dd>
            <ul className="list-disc pl-5 text-body">
              {dna.do.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt className="mb-1 mono-label text-muted">Don’t</dt>
          <dd>
            <ul className="list-disc pl-5 text-body">
              {dna.dont.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      {dna.imageStyle.recipe && (
        <figure className="border-l-2 border-ink pl-4">
          <figcaption className="mb-1 mono-label text-muted">Image style</figcaption>
          <p className="text-body">{dna.imageStyle.recipe}</p>
          <p className="mt-1 text-body-sm text-muted">
            {[dna.imageStyle.lighting, dna.imageStyle.subjects, dna.imageStyle.treatment]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </figure>
      )}

      <DnaExport dna={dna} brand={brand} />

      <p className="text-small text-muted">
        Written by Blip from{" "}
        {[
          dna.from.screenshot && "their homepage screenshot",
          dna.from.css && "its CSS",
          "the brand’s colours and fonts",
        ]
          .filter(Boolean)
          .join(", ")}
        . {!!error && !writing && <span className="text-spark-text">{dnaErrorText(error)} </span>}
      </p>
    </div>
  );
}

/** 3 Dec: the Design DNA as Markdown, to copy or save (for docs, Figma notes or another AI tool). */
function DnaExport({ dna, brand }: { dna: DesignDna; brand: Brand }) {
  const client = useClient();
  const toast = useToast();
  const markdown = () =>
    dnaMarkdown(dna, {
      brandName: client.data?.short_name?.trim() || client.data?.name || "Brand",
      palette: brand.palette,
      fonts: brand.fonts,
    });
  const action =
    "inline-flex min-h-11 items-center gap-1.5 text-body-sm font-medium hover:underline md:min-h-8";
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line pt-4">
      <button
        type="button"
        className={action}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(markdown());
            toast.show({ title: "Design DNA copied as Markdown", pose: "success" });
          } catch {
            toast.show({ title: "Couldn’t copy. Try Download .md instead.", pose: "error" });
          }
        }}
      >
        <Copy size={16} aria-hidden="true" />
        Copy
      </button>
      <button
        type="button"
        className={action}
        onClick={() =>
          saveFile(markdown(), dnaFileName(client.data?.slug), "text/markdown;charset=utf-8")
        }
      >
        <Download size={16} aria-hidden="true" />
        Download .md
      </button>
    </div>
  );
}
