// Studio S1: the templates. A pure function from a Visual (size, style, slide, brand) to drawing steps; svg.ts
// draws them. Everything is placed in code, in proportion to the canvas, so one template works at 4:5, 1:1,
// 9:16, 16:9 and the LinkedIn document size, and text is fitted with the real font (text-fit.ts).
import { type Fit, fitText, type Measure } from "./text-fit";
import { type Colours, SIZES, styleColours, type Visual } from "./spec";

export type Op =
  | {
      t: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string;
      r?: number;
      opacity?: number;
    }
  | {
      t: "text";
      x: number;
      /** Top of the block (svg.ts works out each line's baseline). */
      y: number;
      lines: string[];
      size: number;
      lineHeight: number;
      family: string;
      weight: number;
      fill: string;
      /** Letter spacing in em (small labels). */
      spacing?: number;
      opacity?: number;
      anchor?: "start" | "end";
      /** What the words say, for screen readers / alt text (whole, not wrapped). */
      role?: "headline" | "small" | "number" | "item" | "label" | "brand" | "page" | "fact";
    }
  | {
      t: "image";
      href: string;
      x: number;
      y: number;
      w: number;
      h: number;
      fit: "cover" | "contain";
      r?: number;
      /** contain: which side it sits on. */
      align?: "start" | "end";
    };

export type Drawing = {
  width: number;
  height: number;
  colours: Colours;
  ops: Op[];
  /** Every text block fitted at or above its smallest size (S3 checks "Text is easy to read" with this). */
  fits: boolean;
  /** The smallest text size used, in px at full size (≥ 24 px at 1080 wide reads on a phone). */
  smallestText: number;
};

const LH = { headline: 1.1, body: 1.3 };
/** How much of the background colour covers a background picture. */
export const SCRIM = 0.62;
/** "Bigger headline": how much larger a big headline may be set. */
const BIG = 1.25;

export function layoutVisual(v: Visual, measure: Measure): Drawing {
  const { w: W, h: H } = SIZES[v.size];
  // Every size is in proportion to the shorter side: the same as the width for 4:5, 1:1, 9:16 and the
  // document (so they are unchanged), the height for the wide 16:9 (X, 4 Dec 2026).
  const U = Math.min(W, H);
  const wide = W > H;
  const c = styleColours(v.brand.palette, v.style, v.bg);
  const pad = Math.round(U * 0.074);
  const inner = W - 2 * pad;
  // 9:16 (stories, reels, TikTok covers): the apps put the name, caption and reply bar over the bottom ~15 %,
  // so nothing important goes there (4 Dec 2026, seen in "In the feed").
  const padB = v.size === "9:16" ? Math.round(H * 0.15) : pad;
  const head = v.brand.fonts.heading;
  const body = v.brand.fonts.body;
  const ops: Op[] = [{ t: "rect", x: 0, y: 0, w: W, h: H, fill: c.bg }];
  // A background picture (scene) behind any template but the photo one, under a scrim of the background
  // colour (62 %, the spike's value: the words keep their AA colour against it).
  if (v.slide.photo && v.slide.layout !== "photo") {
    ops.push({ t: "image", href: v.slide.photo, x: 0, y: 0, w: W, h: H, fit: "cover" });
    ops.push({ t: "rect", x: 0, y: 0, w: W, h: H, fill: c.bg, opacity: SCRIM });
  }
  const fitsAll: boolean[] = [];
  const sizes: number[] = [];
  const s = v.slide;
  const upper = (t: string) => (v.brand.upper ? t.toUpperCase() : t);

  const smallSize = Math.round(U * 0.026);
  const logoH = Math.round(U * 0.056);

  const text = (
    words: string,
    box: { x: number; y: number; w: number; h: number },
    o: {
      font: typeof head;
      max: number;
      min: number;
      lineHeight: number;
      maxLines?: number;
      fill: string;
      align?: "top" | "bottom";
      spacing?: number;
      opacity?: number;
      role: Extract<Op, { t: "text" }>["role"];
      anchor?: "start" | "end";
    },
  ): Fit => {
    const fit = fitText(
      words,
      {
        width: box.w,
        height: box.h,
        family: o.font.family,
        weight: o.font.weight,
        max: Math.round(o.role === "headline" && s.big ? o.max * BIG : o.max),
        min: Math.round(o.min),
        lineHeight: o.lineHeight,
        maxLines: o.maxLines,
      },
      measure,
    );
    fitsAll.push(fit.fits);
    sizes.push(fit.size);
    ops.push({
      t: "text",
      x: o.anchor === "end" ? box.x + box.w : box.x,
      y: o.align === "bottom" ? box.y + box.h - fit.height : box.y,
      lines: fit.lines,
      size: fit.size,
      lineHeight: o.lineHeight,
      family: o.font.family,
      weight: o.font.weight,
      fill: o.fill,
      spacing: o.spacing,
      opacity: o.opacity,
      anchor: o.anchor,
      role: o.role,
    });
    return fit;
  };

  /** A one-line small label (body font, capitals, spaced) at (x, y). */
  const label = (
    words: string,
    x: number,
    y: number,
    fill: string,
    role: Extract<Op, { t: "text" }>["role"],
    anchor: "start" | "end" = "start",
    width = inner,
  ) =>
    text(
      words.toUpperCase(),
      anchor === "end"
        ? { x: x - width, y, w: width, h: smallSize * 1.4 }
        : { x, y, w: width, h: smallSize * 1.4 },
      {
        font: { family: body.family, weight: Math.max(body.weight, 500) },
        max: smallSize,
        min: Math.round(U * 0.02),
        lineHeight: 1.2,
        maxLines: 1,
        fill,
        spacing: 0.08,
        role,
        anchor,
      },
    );

  /** The logo (or the brand's name) at the top left, or at `y`. */
  const logo = (y = pad) => {
    if (v.brand.logo)
      ops.push({
        t: "image",
        href: v.brand.logo,
        x: pad,
        y,
        w: Math.round(U * 0.3),
        h: logoH,
        fit: "contain",
        align: "start",
      });
    else
      text(
        v.brand.name,
        { x: pad, y, w: Math.round(U * 0.5), h: logoH },
        {
          font: head,
          max: U * 0.04,
          min: U * 0.026,
          lineHeight: 1.2,
          maxLines: 1,
          fill: c.fg,
          role: "brand",
        },
      );
  };

  /** "acme · 1/5" at the bottom (inner slides, photo posts). */
  const footer = () => {
    const page = s.total && s.total > 1 ? `${s.index ?? 1}/${s.total}` : null;
    label(v.brand.name, pad, H - padB - smallSize * 1.2, c.fg, "brand", "start", inner / 2);
    if (page) label(page, W - pad, H - padB - smallSize * 1.2, c.fg, "page", "end", inner / 3);
    return smallSize * 1.2;
  };

  const top = pad + logoH + Math.round(U * 0.06);

  switch (s.layout) {
    case "cover": {
      logo();
      let bottom = H - padB;
      if (s.small) {
        label(
          `${s.small}${s.total && s.total > 1 ? "  →" : ""}`,
          pad,
          bottom - smallSize * 1.2,
          c.accent,
          "small",
        );
        bottom -= smallSize * 1.2 + Math.round(U * 0.035);
      }
      const bar = v.style !== "dark";
      if (bar) {
        const barH = Math.round(U * 0.012);
        ops.push({
          t: "rect",
          x: pad,
          y: bottom - barH,
          w: Math.round(U * 0.1),
          h: barH,
          fill: c.mark,
        });
        bottom -= barH + Math.round(U * 0.035);
      }
      text(
        upper(s.headline),
        { x: pad, y: top, w: wide ? Math.round(inner * 0.72) : inner, h: bottom - top },
        {
          font: head,
          max: U * 0.105,
          min: U * 0.045,
          lineHeight: LH.headline,
          maxLines: 7,
          fill: c.fg,
          align: "bottom",
          role: "headline",
        },
      );
      break;
    }
    case "quote": {
      let y = pad;
      if (s.small) {
        label(s.small, pad, y, c.accent, "label");
        y += smallSize * 1.2 + Math.round(U * 0.05);
      }
      logo(H - padB - logoH);
      const bottom = H - padB - logoH - Math.round(U * 0.06);
      const quoted = upper(`“${s.headline.replace(/^["“]|["”]$/g, "")}”`);
      if (s.fact?.trim()) {
        // Myth / fact (2 Dec): the myth takes the top half, then a divider, "Fact" and the fact in the
        // body font. Each block is fitted in its own box, so both always fit.
        const gap = Math.round(U * 0.04);
        const mythH = Math.round((bottom - y) * 0.48);
        text(
          quoted,
          { x: pad, y, w: inner, h: mythH },
          {
            font: head,
            max: U * 0.085,
            min: U * 0.045,
            lineHeight: LH.headline,
            maxLines: 5,
            fill: c.fg,
            role: "headline",
          },
        );
        let fy = y + mythH + gap;
        const ruleH = Math.max(2, Math.round(U * 0.003));
        ops.push({ t: "rect", x: pad, y: fy, w: inner, h: ruleH, fill: c.mark });
        fy += ruleH + gap;
        label("Fact", pad, fy, c.accent, "label");
        fy += smallSize * 1.2 + Math.round(U * 0.025);
        text(
          s.fact.trim(),
          { x: pad, y: fy, w: inner, h: bottom - fy },
          {
            font: body,
            max: U * 0.06,
            min: U * 0.035,
            lineHeight: LH.body,
            maxLines: 6,
            fill: c.fg,
            role: "fact",
          },
        );
        break;
      }
      text(
        quoted,
        { x: pad, y, w: inner, h: bottom - y },
        {
          font: head,
          max: U * 0.1,
          min: U * 0.045,
          lineHeight: LH.headline,
          maxLines: 8,
          fill: c.fg,
          role: "headline",
        },
      );
      break;
    }
    case "number": {
      logo();
      const smallH = s.small ? smallSize * 1.2 + Math.round(U * 0.04) : 0;
      if (s.small) label(s.small, pad, H - padB - smallSize * 1.2, c.fg, "small");
      const numberBox = { x: pad, y: top, w: inner, h: Math.round(H * 0.3) };
      const n = text(s.number ?? "", numberBox, {
        font: head,
        max: U * 0.34,
        min: U * 0.12,
        lineHeight: 1,
        maxLines: 1,
        fill: c.accent,
        role: "number",
      });
      const y = top + n.height + Math.round(U * 0.04);
      text(
        upper(s.headline),
        { x: pad, y, w: inner, h: H - padB - smallH - y },
        {
          font: head,
          max: U * 0.065,
          min: U * 0.035,
          lineHeight: LH.headline,
          maxLines: 5,
          fill: c.fg,
          role: "headline",
        },
      );
      break;
    }
    case "list": {
      logo();
      const h = text(
        upper(s.headline),
        { x: pad, y: top, w: inner, h: Math.round(H * 0.22) },
        {
          font: head,
          max: U * 0.08,
          min: U * 0.045,
          lineHeight: LH.headline,
          maxLines: 3,
          fill: c.fg,
          role: "headline",
        },
      );
      const items = (s.items ?? []).slice(0, 5);
      if (!items.length) break;
      const start = top + h.height + Math.round(U * 0.06);
      const rowH = Math.floor((H - padB - start) / Math.max(items.length, 3));
      const numW = Math.round(U * 0.1);
      // One size for every point: the smallest that fits each row.
      const sizeFor = (t: string) =>
        fitText(
          t,
          {
            width: inner - numW,
            height: rowH * 0.8,
            family: body.family,
            weight: body.weight,
            max: Math.round(U * 0.042),
            min: Math.round(U * 0.026),
            lineHeight: LH.body,
            maxLines: 3,
          },
          measure,
        ).size;
      const size = Math.min(...items.map(sizeFor));
      items.forEach((item, i) => {
        const y = start + i * rowH;
        text(
          String(i + 1).padStart(2, "0"),
          { x: pad, y, w: numW, h: size * 1.3 },
          {
            font: head,
            max: size,
            min: size,
            lineHeight: LH.body,
            maxLines: 1,
            fill: c.accent,
            role: "item",
          },
        );
        text(
          item,
          { x: pad + numW, y, w: inner - numW, h: rowH * 0.8 },
          {
            font: body,
            max: size,
            min: Math.min(size, Math.round(U * 0.026)),
            lineHeight: LH.body,
            maxLines: 3,
            fill: c.fg,
            role: "item",
          },
        );
      });
      break;
    }
    case "photo": {
      const r = Math.round(U * 0.02);
      if (wide) {
        // 16:9: the photo on the left half, the headline beside it (stacked, both would be too thin).
        const photoW = Math.round(W * 0.46);
        if (s.photo)
          ops.push({
            t: "image",
            href: s.photo,
            x: pad,
            y: pad,
            w: photoW,
            h: H - 2 * pad,
            fit: "cover",
            r,
          });
        else
          ops.push({
            t: "rect",
            x: pad,
            y: pad,
            w: photoW,
            h: H - 2 * pad,
            fill: c.fg,
            r,
            opacity: 0.08,
          });
        const x = pad + photoW + Math.round(U * 0.07);
        const footH = smallSize * 1.2;
        label(v.brand.name, x, H - padB - footH, c.fg, "brand", "start", W - pad - x);
        text(
          upper(s.headline),
          { x, y: pad, w: W - pad - x, h: H - 2 * pad - footH - Math.round(U * 0.04) },
          {
            font: head,
            max: U * 0.08,
            min: U * 0.04,
            lineHeight: LH.headline,
            maxLines: 5,
            fill: c.fg,
            role: "headline",
          },
        );
        break;
      }
      const photoH = Math.round(H * 0.52);
      if (s.photo)
        ops.push({
          t: "image",
          href: s.photo,
          x: pad,
          y: pad,
          w: inner,
          h: photoH,
          fit: "cover",
          r,
        });
      else
        ops.push({ t: "rect", x: pad, y: pad, w: inner, h: photoH, fill: c.fg, r, opacity: 0.08 });
      const footH = footer();
      const y = pad + photoH + Math.round(U * 0.06);
      text(
        upper(s.headline),
        { x: pad, y, w: inner, h: H - padB - footH - Math.round(U * 0.04) - y },
        {
          font: head,
          max: U * 0.08,
          min: U * 0.04,
          lineHeight: LH.headline,
          maxLines: 4,
          fill: c.fg,
          role: "headline",
        },
      );
      break;
    }
    case "point": {
      const n = text(
        s.number ?? String(s.index ?? 1).padStart(2, "0"),
        { x: pad, y: pad, w: inner, h: U * 0.1 },
        {
          font: head,
          max: U * 0.07,
          min: U * 0.05,
          lineHeight: 1.1,
          maxLines: 1,
          fill: c.accent,
          role: "number",
        },
      );
      const footH = footer();
      const y = pad + n.height + Math.round(U * 0.06);
      text(
        upper(s.headline),
        { x: pad, y, w: inner, h: H - padB - footH - Math.round(U * 0.06) - y },
        {
          font: head,
          max: U * 0.085,
          min: U * 0.042,
          lineHeight: LH.headline,
          maxLines: 7,
          fill: c.fg,
          role: "headline",
        },
      );
      if (s.small) label(s.small, pad, H - padB - footH - Math.round(U * 0.06), c.fg, "small");
      break;
    }
  }
  return {
    width: W,
    height: H,
    colours: c,
    ops,
    fits: fitsAll.every(Boolean),
    smallestText: sizes.length ? Math.min(...sizes) : 0,
  };
}

/** What a drawing says, in order (the start of alt text; S2 adds Blip's description). */
export function drawingText(d: Drawing): string {
  // In reading order: top to bottom, then left to right (not the order things were drawn).
  return d.ops
    .filter((o): o is Extract<Op, { t: "text" }> => o.t === "text" && o.role !== "page")
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((o) => o.lines.join(" "))
    .join(". ");
}
