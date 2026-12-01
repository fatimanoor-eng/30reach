import type { CSSProperties } from "react";
import { type BrandFonts, colorOf, contrastRatio, type Swatch } from "./brand-rules";
import { fontStack, useBrandFonts } from "./fonts";

export type PreviewKind = "cover" | "stat" | "list";

/**
 * A small picture of a post in the brand's colours and fonts (18a, 18f, 18c "Brand in action", M26).
 * It's an image of a post, not page text: one label for screen readers, sizes scale with the box
 * (container units), so the same preview works at 104 px and at 280 px. Brand colours and fonts are
 * the client's data, so they're inline styles, not design tokens. Hidden until the fonts are ready
 * (≤ 4 s), so it never flashes in a fallback font.
 */
export function PostPreview({
  palette,
  fonts,
  brandName,
  logoUrl,
  kind = "cover",
  headline,
  small,
  items = [],
  upper = false,
  bgRole = "bg",
  className = "",
  label,
}: {
  palette: readonly Swatch[];
  fonts: Partial<BrandFonts>;
  brandName: string;
  logoUrl?: string | null;
  kind?: PreviewKind;
  headline: string;
  small?: string;
  items?: string[];
  upper?: boolean;
  /** The background: the brand background (default) or a brand colour (stat tiles). */
  bgRole?: Swatch["role"];
  className?: string;
  /** Screen-reader label; default "Sample post: {headline}". */
  label?: string;
}) {
  const ready = useBrandFonts([fonts.heading, fonts.body]);
  const bg = colorOf(palette, bgRole) ?? colorOf(palette, "bg") ?? "#FFFFFF";
  const text = bgRole === "bg" ? (colorOf(palette, "text") ?? "#0B0B0C") : pickText(palette, bg);
  const accent = colorOf(palette, "accent") ?? colorOf(palette, "primary") ?? text;
  const heading: CSSProperties = {
    fontFamily: fontStack(fonts.heading?.family),
    fontWeight: fonts.heading?.weight ?? 500,
  };
  const body: CSSProperties = {
    fontFamily: fontStack(fonts.body?.family),
    fontWeight: fonts.body?.weight ?? 400,
  };

  return (
    <div
      role="img"
      aria-label={label ?? `Sample post: ${headline}`}
      className={`@container relative flex flex-col overflow-hidden ${className}`}
      style={{ background: bg, color: text }}
    >
      <div
        className={`flex h-full flex-col p-[7cqw] transition-opacity duration-200 motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
      >
        {logoUrl ? (
          <img src={logoUrl} alt="" className="h-[7cqw] max-w-[40cqw] self-start object-contain" />
        ) : (
          <span className="text-[5.5cqw] leading-none" style={{ ...body, fontWeight: 600 }}>
            {brandName}
          </span>
        )}

        {kind === "list" ? (
          <div className="mt-[8cqw] flex flex-col gap-[3cqw]">
            <p className="text-[9cqw] leading-[1.1]" style={heading}>
              {headline}
            </p>
            <ol className="flex flex-col gap-[2cqw]">
              {items.slice(0, 3).map((item, i) => (
                <li key={item} className="flex gap-[3cqw] text-[5cqw] leading-tight" style={body}>
                  <span style={{ color: accent }}>{String(i + 1).padStart(2, "0")}</span>
                  {item}
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <div className="mt-auto flex flex-col gap-[3cqw]">
            <p
              className={`${kind === "stat" ? "text-[17cqw] leading-none" : "text-[10cqw] leading-[1.12]"} ${upper ? "uppercase" : ""}`}
              style={heading}
            >
              {headline}
            </p>
            {small && (
              <p className="text-[4.5cqw] leading-snug" style={body}>
                {small}
              </p>
            )}
            {kind === "cover" && (
              <span
                aria-hidden="true"
                className="block h-[2.4cqw] w-[12cqw]"
                style={{ background: accent }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Text on a brand colour: the brand's text colour if it reads, else ink / white. */
function pickText(palette: readonly Swatch[], bg: string): string {
  const brandText = colorOf(palette, "text");
  const bgLight = colorOf(palette, "bg");
  // On a coloured tile, whichever of the brand's text and background colours stands out more.
  const candidates = [brandText, bgLight, "#0B0B0C", "#FFFFFF"].filter(Boolean) as string[];
  return candidates.reduce((best, c) =>
    contrastRatio(c, bg) > contrastRatio(best, bg) ? c : best,
  );
}
