import { Pencil } from "lucide-react";
import { useId } from "react";
import { Button } from "../../components/Button";
import { shortLine } from "./bento-rules";
import { EmptyBox, IconAction } from "./BrandTile";
import { type Brand, colorOf, notFreeFont, ROLE_SHORT, readableOn } from "./brand-rules";
import { fontStack, useBrandFonts } from "./fonts";

/**
 * 18c / M26 hero, refined (18i, 4 Dec): the brand at a glance, drawn in the client's own colours and fonts
 * (their data, so inline styles). Left: logo, name, one short line, voice traits. Right (from 768 px): the
 * colour swatches with hex codes, and Aa for each font. Edit look is an icon button (top right); after a
 * scan, Fix look / Looks right stay as words. 18j fonts: found (Aa + "Fraunces · Headings"), their font isn't
 * free (the closest free match, a note, Pick another / Upload their font), none found (Pick a font / Use a
 * starter look). Labels in the body font; mono only for hex codes.
 */
export function BrandHero({
  brand,
  name,
  description,
  logoUrl,
  onEditLook,
  confirm,
  onUploadFont,
  uploadingFont,
  fontError,
  onStarterLook,
}: {
  brand: Brand;
  name: string;
  description: string | null;
  logoUrl?: string | null;
  onEditLook: () => void;
  /** 18d: after a scan, "Looks right" beside Edit look until the look is confirmed. */
  confirm?: { onConfirm: () => void; busy: boolean };
  /** 18j: their font isn't free → upload their own font file. */
  onUploadFont: (file: File) => void;
  uploadingFont: boolean;
  fontError: string | null;
  /** 18j: no font found → start from a starter look. */
  onStarterLook: () => void;
}) {
  // 18g: the scan found a font that isn't free; the fix sits where the fonts would be.
  const original = notFreeFont(brand.fonts);
  const ready = useBrandFonts([brand.fonts.heading, brand.fonts.body]);
  const bg = colorOf(brand.palette, "bg") ?? "#FFFFFF";
  const text = colorOf(brand.palette, "text") ?? "#0B0B0C";
  const heading = {
    fontFamily: fontStack(brand.fonts.heading?.family),
    fontWeight: brand.fonts.heading?.weight ?? 500,
  };
  const body = {
    fontFamily: fontStack(brand.fonts.body?.family),
    fontWeight: brand.fonts.body?.weight ?? 400,
  };
  const traits = brand.voice.traits ?? [];
  const noFont = !brand.fonts.heading && !brand.fonts.body;
  const fontInput = useId();
  return (
    <section
      aria-label="Look"
      className="rounded-card p-5 md:p-8"
      style={{ background: bg, color: text }}
    >
      <div
        className={`grid gap-6 transition-opacity duration-200 motion-reduce:transition-none md:gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] xl:gap-10 ${ready ? "opacity-100" : "opacity-0"}`}
      >
        <div className="flex min-w-0 flex-col items-start gap-4">
          <div className="flex w-full items-start justify-between gap-3">
            <span
              className="inline-flex size-14 items-center justify-center overflow-hidden rounded-control p-1.5 md:size-18"
              style={{ background: text, color: bg }}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={`${name} logo`}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-body font-semibold" style={body}>
                  {name.slice(0, 3).toLowerCase()}
                </span>
              )}
            </span>
            {!confirm && (
              <span className="rounded-control bg-surface/80">
                <IconAction
                  label="Edit look"
                  icon={<Pencil size={16} aria-hidden="true" />}
                  onClick={onEditLook}
                />
              </span>
            )}
          </div>
          <h2 className="text-heading-lg" style={heading}>
            {name}
          </h2>
          {shortLine(description) && (
            <p className="max-w-130 text-body md:text-card md:font-normal" style={body}>
              {shortLine(description)}
            </p>
          )}
          {traits.length > 0 && (
            <ul aria-label="Voice in a few words" className="flex flex-wrap gap-2">
              {traits.map((t) => (
                <li key={t} className="rounded-full bg-surface px-2.5 py-1 text-small text-ink">
                  {t}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4 md:gap-5 xl:flex-row xl:items-stretch">
          <ul
            aria-label="Colours"
            className="flex h-16 overflow-hidden rounded-control md:h-44 md:rounded-card xl:h-auto xl:min-h-44 xl:flex-1"
          >
            {brand.palette.map((s) => (
              <li
                key={s.role}
                className="flex min-w-0 flex-1 flex-col justify-end p-2 md:p-2.5"
                style={{ background: s.hex, color: readableOn(s.hex) }}
              >
                <span className="sr-only">
                  {ROLE_SHORT[s.role]} {s.hex}
                </span>
                <span aria-hidden="true" className="hidden truncate mono-label md:block">
                  {s.hex}
                </span>
              </li>
            ))}
          </ul>
          {noFont ? null : (
            <div className="flex gap-10 xl:flex-col xl:justify-around xl:gap-4">
              {(["heading", "body"] as const).map((k) => {
                const f = brand.fonts[k];
                if (!f) return null;
                return (
                  <div key={k} className="flex flex-col gap-1">
                    <span
                      aria-hidden="true"
                      className="text-kpi"
                      style={{ fontFamily: fontStack(f.family), fontWeight: f.weight }}
                    >
                      Aa
                    </span>
                    <span className="text-small opacity-70">
                      {f.family} · {k === "heading" ? "Headings" : "Body"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {original && (
        <div className="mt-5 flex flex-col gap-3 rounded-control bg-surface/80 p-4 text-ink xl:ml-auto xl:max-w-[34rem]">
          <p className="text-body-sm">
            Their font, {original}, isn’t free. Using the closest free match.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onEditLook}>
              Pick another
            </Button>
            <label
              htmlFor={fontInput}
              aria-disabled={uploadingFont || undefined}
              className={`inline-flex min-h-11 items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10 ${uploadingFont ? "pointer-events-none opacity-40" : "cursor-pointer"}`}
            >
              {uploadingFont ? "Uploading…" : "Upload their font"}
            </label>
            <input
              id={fontInput}
              type="file"
              accept=".woff2,.woff,.ttf,.otf"
              className="sr-only"
              disabled={uploadingFont}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) onUploadFont(file);
              }}
            />
          </div>
          {fontError && (
            <p role="alert" className="text-small text-spark-text">
              {fontError}
            </p>
          )}
        </div>
      )}
      {noFont && (
        <EmptyBox
          className="mt-5 bg-surface/80 text-ink xl:ml-auto xl:max-w-[34rem]"
          title="No font found on their site"
          text="Blip couldn’t read a font. Pick one, or start from a starter look."
          actions={
            <>
              <Button onClick={onEditLook}>Pick a font</Button>
              <Button variant="secondary" onClick={onStarterLook}>
                Use a starter look
              </Button>
            </>
          }
        />
      )}
      {confirm ? (
        <div className="mt-4 flex flex-wrap items-center gap-4 md:mt-2">
          <button
            type="button"
            onClick={onEditLook}
            className="inline-flex min-h-11 items-center text-body-sm font-medium hover:underline md:min-h-8"
          >
            Fix look
          </button>
          <button
            type="button"
            onClick={confirm.onConfirm}
            disabled={confirm.busy}
            className="inline-flex min-h-11 items-center rounded-control border border-current px-3 text-body-sm font-medium disabled:opacity-40 md:min-h-8"
          >
            {confirm.busy ? "Saving…" : "Looks right"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
