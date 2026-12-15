// The frozen week report as a PDF (Figma 25e–g): A4, BDO Grotesk + Departure Mono embedded with @pdf-lib/fontkit,
// "breakthirty × client" on every page, screenshots as images. No browser APIs here (the assets come in as bytes),
// so Vitest builds real PDFs from it (report-pdf.test.ts). The browser side (fonts, logos, screenshots): pdf-assets.ts.
//
// Fonts come as TTF (public/fonts/pdf, converted from the app's .woff2: a PDF viewer can't read a .woff2) and are
// subset, so a PDF holds only the letters it uses.
// Mono is used only for the numbered section labels (Figma tweak, 15 Dec).
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  PDFString,
  rgb,
  StandardFonts,
  type RGB,
} from "pdf-lib";
import { WORDMARK_PATHS, WORDMARK_VIEWBOX } from "../../../components/wordmark-paths";
import { PLATFORM_MARKS } from "../../../components/icons/platform-marks";
import { type FrozenReport, SECTION } from "./report-data";
import {
  formatDuration,
  type LogPlatform,
  PLATFORM_LABEL,
  weekLabel,
  weekLongLabel,
} from "./report-rules";

export type PdfImage = { bytes: Uint8Array; type: "png" | "jpg" };

export type PdfAssets = {
  /** The TTF fonts; null when they couldn't be loaded: the PDF then uses the standard PDF fonts. */
  fonts: { regular: Uint8Array; medium: Uint8Array; mono: Uint8Array } | null;
  /** The client's wide logo (wordmark) if it has one, else its square logo, else none (initials). */
  clientLogo?: (PdfImage & { wide: boolean }) | null;
  clientInitials: string;
  /** Square logo / initials tile colour (#rrggbb), when there's no logo. */
  clientColor?: string | null;
  /** Screenshots by their path in the report. */
  shots: Map<string, PdfImage>;
};

const hex = (h: string): RGB => {
  const n = Number.parseInt(h.replace("#", ""), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const C = {
  ink: hex("#0b0b0c"),
  muted: hex("#6a7782"),
  mutedStrong: hex("#4e5a63"),
  line: hex("#e2e2dc"),
  soft: hex("#e9e9e3"),
  tint: hex("#f7f7f4"),
  flash: hex("#f4eb02"),
  okBg: hex("#e1eee6"),
  okText: hex("#0c5238"),
  you: hex("#fff9c2"),
  bloom: hex("#fad7ff"),
  white: hex("#ffffff"),
};

// A4 in points; the Figma page is 794 × 1123 px, so 1 px = 0.75 pt.
const W = 595.28;
const H = 841.89;
const PX = 0.75;
const LEFT = 52 * PX;
const RIGHT = W - 52 * PX;
const WIDTH = RIGHT - LEFT;
const TOP = 40 * PX;
const BOTTOM = H - 56 * PX; // above the footer

/** Characters the fonts don't have (emoji and other symbols) out; spaces tidied. */
export function pdfSafe(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\u{FE0F}|\u{200D}/gu, "")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

/** Words into lines that fit `width` (a word longer than a line is cut by characters). */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of pdfSafe(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ").filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      if (font.widthOfTextAtSize(word, size) <= width) {
        line = word;
        continue;
      }
      let part = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(part + ch, size) > width) {
          out.push(part);
          part = ch;
        } else part += ch;
      }
      line = part;
    }
    out.push(line);
  }
  return out;
}

const roundRect = (w: number, h: number, r: number) =>
  `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;

type Fonts = { regular: PDFFont; medium: PDFFont; mono: PDFFont };

class Writer {
  page!: PDFPage;
  /** From the top of the page. */
  y = 0;
  pages: PDFPage[] = [];
  constructor(
    readonly doc: PDFDocument,
    readonly f: Fonts,
    readonly header: (page: PDFPage) => number,
  ) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.pages.push(this.page);
    this.y = this.header(this.page);
  }
  /** Start a new page unless `h` more points fit. */
  ensure(h: number) {
    if (this.y + h > BOTTOM) this.newPage();
  }
  text(
    s: string,
    x: number,
    top: number,
    o: { font?: PDFFont; size?: number; color?: RGB; page?: PDFPage } = {},
  ) {
    const size = o.size ?? 10;
    (o.page ?? this.page).drawText(pdfSafe(s), {
      x,
      y: H - top - size * 0.8,
      size,
      font: o.font ?? this.f.regular,
      color: o.color ?? C.ink,
    });
  }
  /** Wrapped text from the cursor; returns its height. */
  para(
    s: string,
    o: {
      font?: PDFFont;
      size?: number;
      color?: RGB;
      x?: number;
      width?: number;
      lead?: number;
    } = {},
  ) {
    const size = o.size ?? 10;
    const lead = o.lead ?? size * 1.45;
    const lines = wrap(s, o.font ?? this.f.regular, size, o.width ?? WIDTH);
    for (const line of lines) {
      this.ensure(lead);
      this.text(line, o.x ?? LEFT, this.y, { ...o, size });
      this.y += lead;
    }
    return lines.length * lead;
  }
  box(x: number, top: number, w: number, h: number, o: { fill?: RGB; border?: RGB; r?: number }) {
    this.page.drawSvgPath(roundRect(w, h, o.r ?? 6), {
      x,
      y: H - top,
      color: o.fill,
      borderColor: o.border,
      borderWidth: o.border ? 0.75 : 0,
    });
  }
  label(s: string) {
    this.ensure(40);
    this.text(s.toUpperCase(), LEFT, this.y, { font: this.f.mono, size: 8.25, color: C.muted });
    this.y += 18;
  }
  mark(platform: LogPlatform, x: number, top: number, size: number) {
    const m =
      platform in PLATFORM_MARKS ? PLATFORM_MARKS[platform as keyof typeof PLATFORM_MARKS] : null;
    if (!m) return false;
    const scale = size / m.artboard;
    this.page.drawSvgPath(m.d, { x, y: H - top, scale, color: C.ink });
    return true;
  }
}

/**
 * A standard PDF font can only write its own small character set (it throws on anything else): letters outside it
 * become "?" instead of stopping the PDF. Used only when the TTF fonts couldn't be loaded.
 */
function standard(font: PDFFont): PDFFont {
  const set = new Set(font.getCharacterSet());
  const clean = (t: string) =>
    Array.from(t, (c) => (c === "\n" || set.has(c.codePointAt(0) ?? 0) ? c : "?")).join("");
  const encode = font.encodeText.bind(font);
  const width = font.widthOfTextAtSize.bind(font);
  font.encodeText = (t) => encode(clean(t));
  font.widthOfTextAtSize = (t, size) => width(clean(t), size);
  return font;
}

/** The PDF of a frozen report; usually 3 pages. */
export async function buildReportPdf(
  r: FrozenReport,
  assets: PdfAssets,
): Promise<{ bytes: Uint8Array; pages: number }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Community report · ${r.client} · ${weekLabel(r.week)}`);
  doc.setAuthor("breakthirty");
  doc.setCreator("30reach");
  const f: Fonts = assets.fonts
    ? {
        regular: await doc.embedFont(assets.fonts.regular, { subset: true }),
        medium: await doc.embedFont(assets.fonts.medium, { subset: true }),
        mono: await doc.embedFont(assets.fonts.mono, { subset: true }),
      }
    : {
        regular: standard(await doc.embedFont(StandardFonts.Helvetica)),
        medium: standard(await doc.embedFont(StandardFonts.HelveticaBold)),
        mono: standard(await doc.embedFont(StandardFonts.Courier)),
      };
  const embed = (img: PdfImage): Promise<PDFImage> =>
    img.type === "png" ? doc.embedPng(img.bytes) : doc.embedJpg(img.bytes);
  const logo = assets.clientLogo ? await embed(assets.clientLogo).catch(() => null) : null;

  // ── header: breakthirty × client · Community report
  const header = (page: PDFPage) => {
    const top = TOP;
    const wmH = 15;
    const wmScale = wmH / WORDMARK_VIEWBOX.height;
    for (const d of WORDMARK_PATHS)
      page.drawSvgPath(d, { x: LEFT, y: H - top, scale: wmScale, color: C.ink });
    let x = LEFT + WORDMARK_VIEWBOX.width * wmScale + 10;
    page.drawText("×", { x, y: H - top - 12, size: 13, font: f.regular, color: C.muted });
    x += f.regular.widthOfTextAtSize("×", 13) + 10;
    if (logo && assets.clientLogo?.wide) {
      const h = 18;
      const w = Math.min((logo.width / logo.height) * h, 140);
      page.drawImage(logo, {
        x,
        y: H - top - h + 1,
        width: w,
        height: (w / logo.width) * logo.height,
      });
    } else {
      const s = 21;
      if (logo) page.drawImage(logo, { x, y: H - top - s + 2, width: s, height: s });
      else {
        page.drawSvgPath(roundRect(s, s, 4), {
          x,
          y: H - top + 2,
          color: assets.clientColor ? hex(assets.clientColor) : C.bloom,
        });
        const ini = pdfSafe(assets.clientInitials).slice(0, 2).toUpperCase() || "·";
        const iw = f.medium.widthOfTextAtSize(ini, 8.5);
        page.drawText(ini, {
          x: x + (s - iw) / 2,
          y: H - top - 12.5,
          size: 8.5,
          font: f.medium,
          color: C.ink,
        });
      }
      page.drawText(pdfSafe(r.client), {
        x: x + s + 7,
        y: H - top - 13,
        size: 11.5,
        font: f.medium,
        color: C.ink,
      });
    }
    const label = "Community report";
    page.drawText(label, {
      x: RIGHT - f.regular.widthOfTextAtSize(label, 8.5),
      y: H - top - 11,
      size: 8.5,
      font: f.regular,
      color: C.muted,
    });
    page.drawLine({
      start: { x: LEFT, y: H - top - 30 },
      end: { x: RIGHT, y: H - top - 30 },
      thickness: 0.75,
      color: C.line,
    });
    return top + 52;
  };
  const w = new Writer(doc, f, header);
  const n = r.numbers;

  // ── cover + 1 · This week at a glance (Proof of work on the team side)
  w.text(`Week of ${weekLongLabel(r.week)}`, LEFT, w.y, { size: 10, color: C.muted });
  w.y += 20;
  w.para(`${n.replies} ${n.replies === 1 ? "reply" : "replies"} for ${r.client} this week`, {
    font: f.medium,
    size: 24,
    lead: 29,
  });
  w.y += 6;
  w.para(
    `Conversations the breakthirty team joined for ${r.client}, what came of them, and what we’ll do next.`,
    { size: 10.5, color: C.mutedStrong, lead: 15.5 },
  );
  w.y += 22;
  w.label(`1 · ${SECTION.proofClient}`);
  const kpis: [string, string][] = [
    [String(n.replies), "Replies"],
    [String(n.platforms.length), n.platforms.length === 1 ? "Platform" : "Platforms"],
    [String(n.highlights), n.highlights === 1 ? "Highlight" : "Highlights"],
    [String(n.repliedToUs), "Replied to us"],
  ];
  const gap = 8;
  const kw = (WIDTH - gap * 3) / 4;
  kpis.forEach(([v, l], i) => {
    const x = LEFT + i * (kw + gap);
    w.box(x, w.y, kw, 52, { fill: C.tint, r: 7 });
    w.text(v, x + 11, w.y + 10, { font: f.medium, size: 21 });
    w.text(l, x + 11, w.y + 36, { size: 9, color: C.mutedStrong });
  });
  w.y += 52 + 20;
  // Time spent: only when the team turned on "Show hours to the client"; the total, never per person.
  if (r.showHours && n.minutes > 0) {
    w.y -= 12;
    const time = formatDuration(n.minutes);
    w.box(LEFT, w.y, WIDTH, 30, { fill: C.tint, r: 7 });
    w.text("Time the team spent this week", LEFT + 11, w.y + 10, { size: 9, color: C.mutedStrong });
    w.text(time, RIGHT - 11 - f.medium.widthOfTextAtSize(time, 11), w.y + 9, {
      font: f.medium,
      size: 11,
    });
    w.y += 30 + 20;
  }

  // replies by day
  w.text("Replies by day", LEFT, w.y, { font: f.medium, size: 9, color: C.muted });
  w.y += 18;
  const maxDay = Math.max(1, ...n.days);
  const barH = 96;
  const colW = WIDTH / 7;
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  n.days.forEach((v, i) => {
    const h = v ? Math.max(3, (v / maxDay) * barH) : 0;
    const x = LEFT + i * colW + 4;
    const bw = colW - 8;
    const base = w.y + 14 + barH;
    if (h)
      w.box(x, base - h, bw, h, {
        fill: v === maxDay && n.days.filter((d) => d === maxDay).length === 1 ? C.flash : C.ink,
        r: 3,
      });
    const label = String(v);
    w.text(label, x + (bw - f.regular.widthOfTextAtSize(label, 8.5)) / 2, base - h - 13, {
      size: 8.5,
      color: C.mutedStrong,
    });
    w.text(days[i], x + (bw - f.regular.widthOfTextAtSize(days[i], 8.5)) / 2, base + 5, {
      size: 8.5,
      color: C.muted,
    });
  });
  w.y += 14 + barH + 26;

  // replies by platform
  w.text("Replies by platform", LEFT, w.y, { font: f.medium, size: 9, color: C.muted });
  w.y += 18;
  const maxP = Math.max(1, ...n.platforms.map((p) => p.count));
  for (const p of n.platforms) {
    w.ensure(18);
    const hasMark = w.mark(p.platform, LEFT, w.y + 0.5, 10.5);
    w.text(PLATFORM_LABEL[p.platform], LEFT + (hasMark ? 17 : 0), w.y, { size: 9 });
    const tx = LEFT + 78;
    const tw = WIDTH - 78 - 28;
    w.box(tx, w.y + 3, tw, 4.5, { fill: C.soft, r: 2.25 });
    w.box(tx, w.y + 3, Math.max(4.5, (p.count / maxP) * tw), 4.5, { fill: C.ink, r: 2.25 });
    const c = String(p.count);
    w.text(c, RIGHT - f.regular.widthOfTextAtSize(c, 9), w.y, { size: 9 });
    w.y += 18;
  }
  w.y += 4;
  w.para(
    "Counts every reply the breakthirty team made this week, including DMs and posts in groups.",
    { size: 8.25, color: C.muted, lead: 12 },
  );

  // ── 2 · This week’s highlights (a new page, like the design)
  if (r.highlights.length) {
    w.newPage();
    w.label(`2 · ${SECTION.highlights}`);
    w.para("Our best conversations and what came of them", {
      font: f.medium,
      size: 16.5,
      lead: 22,
    });
    w.y += 8;
    for (const h of r.highlights) {
      const shot = h.shot ? assets.shots.get(h.shot) : undefined;
      const img = shot ? await embed(shot).catch(() => null) : null;
      const imgW = img ? 97 : 0;
      const pad = 12;
      const textW = WIDTH - pad * 2 - (img ? imgW + 12 : 0);
      // measure
      const qLines = h.quote ? wrap(`“${h.quote}”`, f.regular, 9, textW).slice(0, 4) : [];
      const rLines = wrap(h.reply, f.regular, 9, textW).slice(0, 6);
      const oLines = h.outcome ? wrap(h.outcome, f.medium, 8.25, textW - 24).slice(0, 2) : [];
      const urlLine = h.url ? h.url.replace(/^https:\/\//, "") : "";
      const textH =
        14 +
        (qLines.length ? qLines.length * 12.5 + 6 : 0) +
        12 +
        rLines.length * 12.5 +
        (oLines.length ? 6 + oLines.length * 11.5 + 8 : 0) +
        (urlLine ? 16 : 0);
      const imgH = img ? Math.min(128, (img.height / img.width) * imgW) : 0;
      const cardH = Math.max(textH, imgH) + pad * 2;
      w.ensure(cardH + 10);
      const top = w.y;
      w.box(LEFT, top, WIDTH, cardH, { border: C.line, r: 7 });
      let y = top + pad;
      const x = LEFT + pad;
      const hasMark = w.mark(h.platform, x, y + 0.5, 10.5);
      w.text(h.where, x + (hasMark ? 16 : 0), y, { font: f.medium, size: 10 });
      y += 14;
      for (const l of qLines) {
        w.text(l, x, y, { size: 9, color: C.muted });
        y += 12.5;
      }
      if (qLines.length) y += 6;
      w.text("Our reply", x, y, { font: f.medium, size: 7.5, color: C.muted });
      y += 12;
      for (const l of rLines) {
        w.text(l, x, y, { size: 9 });
        y += 12.5;
      }
      if (oLines.length) {
        y += 6;
        const ow = Math.min(
          textW,
          Math.max(...oLines.map((l) => f.medium.widthOfTextAtSize(l, 8.25))) + 24,
        );
        const oh = oLines.length * 11.5 + 6;
        w.box(x, y - 3, ow, oh, { fill: C.okBg, r: 4.5 });
        // check mark
        w.page.drawSvgPath("M0 3.5L2.6 6L8 0.5", {
          x: x + 6,
          y: H - y - 2,
          borderColor: C.okText,
          borderWidth: 1.2,
        });
        for (const l of oLines) {
          w.text(l, x + 18, y, { font: f.medium, size: 8.25, color: C.okText });
          y += 11.5;
        }
        y += 8;
      }
      if (urlLine) {
        const u = wrap(urlLine, f.regular, 8.25, textW)[0];
        w.text(u.length < urlLine.length ? `${u.slice(0, -1)}…` : u, x, y, {
          size: 8.25,
          color: C.mutedStrong,
        });
        const link = doc.context.register(
          doc.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [x, H - y - 10, x + textW, H - y + 1],
            Border: [0, 0, 0],
            A: { Type: "Action", S: "URI", URI: PDFString.of(h.url!) },
          }),
        );
        w.page.node.addAnnot(link);
      }
      if (img) {
        const ih = imgH;
        w.page.drawImage(img, {
          x: RIGHT - pad - imgW,
          y: H - (top + pad) - ih,
          width: imgW,
          height: ih,
        });
      }
      w.y = top + cardH + 10;
    }
  }

  // ── 3 · What people asked about, 4 · Ideas for next posts, 5 · Next week’s focus (a new page)
  const hasRest = r.themes.length || r.rising.length || r.ideas.length || r.next;
  if (hasRest) {
    w.newPage();
    if (r.themes.length) {
      w.label(`3 · ${SECTION.themes}`);
      for (const t of r.themes) {
        const lines = wrap(t.text, f.regular, 9, WIDTH - 12);
        const h = 16 + lines.length * 12.5;
        w.ensure(h + 12);
        const top = w.y;
        w.page.drawLine({
          start: { x: LEFT, y: H - top + 1 },
          end: { x: LEFT, y: H - top - h + 3 },
          thickness: 1.5,
          color: C.ink,
        });
        w.text(t.title, LEFT + 11, top, { font: f.medium, size: 10.5 });
        if (t.count) {
          const c = `${t.count} ${t.count === 1 ? "conversation" : "conversations"}`;
          w.text(c, RIGHT - f.regular.widthOfTextAtSize(c, 8.25), top + 1, {
            size: 8.25,
            color: C.muted,
          });
        }
        let y = top + 16;
        for (const l of lines) {
          w.text(l, LEFT + 11, y, { size: 9, color: C.mutedStrong });
          y += 12.5;
        }
        w.y = top + h + 12;
      }
      w.y += 8;
    }
    if (r.rising.length || r.ideas.length) {
      w.label(`4 · ${SECTION.ideas}`);
      const both = r.rising.length && r.ideas.length;
      const colW2 = both ? (WIDTH - 12) / 2 : WIDTH;
      const ideaLines = r.ideas.map((i) => wrap(`• ${i}`, f.regular, 9, colW2 - 22));
      const hRising = r.rising.length ? 30 + r.rising.length * 15 : 0;
      const hIdeas = r.ideas.length
        ? 30 + ideaLines.reduce((a, l) => a + l.length * 12.5 + 3, 0)
        : 0;
      const h = Math.max(hRising, hIdeas);
      w.ensure(h + 16);
      const top = w.y;
      let x = LEFT;
      if (r.rising.length) {
        w.box(x, top, colW2, h, { fill: C.tint, r: 7 });
        w.text("Searches on the rise", x + 11, top + 11, { font: f.medium, size: 9.75 });
        let y = top + 30;
        for (const s of r.rising) {
          const q = wrap(s.query, f.regular, 9, colW2 - 80)[0];
          w.text(q, x + 11, y, { size: 9 });
          w.text(s.growth, x + colW2 - 11 - f.medium.widthOfTextAtSize(s.growth, 9), y, {
            font: f.medium,
            size: 9,
            color: C.okText,
          });
          y += 15;
        }
        x += colW2 + 12;
      }
      if (r.ideas.length) {
        w.box(x, top, colW2, h, { fill: C.tint, r: 7 });
        w.text("Post ideas", x + 11, top + 11, { font: f.medium, size: 9.75 });
        let y = top + 30;
        for (const lines of ideaLines) {
          for (const l of lines) {
            w.text(l, x + 11, y, { size: 9 });
            y += 12.5;
          }
          y += 3;
        }
      }
      w.y = top + h + 20;
    }
    if (r.next) {
      const items = r.next
        .split("\n")
        .map((l) => l.replace(/^\s*[•\-*]\s*/, "").trim())
        .filter(Boolean);
      const lines = items.map((i) => wrap(`• ${i}`, f.regular, 10, WIDTH - 28));
      const h = 34 + lines.reduce((a, l) => a + l.length * 15, 0) + 6;
      w.ensure(h + 10);
      const top = w.y;
      w.box(LEFT, top, WIDTH, h, { fill: C.you, r: 7 });
      w.text(`5 · ${SECTION.next}`.toUpperCase(), LEFT + 14, top + 13, {
        font: f.mono,
        size: 8.25,
        color: C.mutedStrong,
      });
      let y = top + 32;
      for (const ls of lines)
        for (const l of ls) {
          w.text(l, LEFT + 14, y, { size: 10 });
          y += 15;
        }
      w.y = top + h + 12;
    }
  }

  // ── closing line on the last page, then the footer on every page
  const frozen = `Finalized by ${r.frozenBy} on ${new Date(r.frozenAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. The numbers count every reply the breakthirty team made this week.`;
  const closeLines = wrap(frozen, f.regular, 8.25, WIDTH);
  w.ensure(closeLines.length * 12 + 4);
  let cy = BOTTOM - closeLines.length * 12;
  for (const l of closeLines) {
    w.text(l, LEFT, cy, { size: 8.25, color: C.muted });
    cy += 12;
  }
  const total = w.pages.length;
  const foot = `breakthirty · Community report · ${weekLabel(r.week)} ${r.week.slice(0, 4)}`;
  w.pages.forEach((page, i) => {
    const y = 36 * PX; // pdf-lib measures y from the bottom of the page
    page.drawText(pdfSafe(foot), { x: LEFT, y, size: 8.25, font: f.regular, color: C.muted });
    const num = `${i + 1} / ${total}`;
    page.drawText(num, {
      x: RIGHT - f.regular.widthOfTextAtSize(num, 8.25),
      y,
      size: 8.25,
      font: f.regular,
      color: C.muted,
    });
  });

  return { bytes: await doc.save(), pages: total };
}

/** "community-report-debbie-carol-2026-12-08.pdf" */
export function pdfFileName(r: Pick<FrozenReport, "client" | "week">): string {
  const slug = r.client
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .slice(0, 40);
  return `community-report-${slug || "client"}-${r.week}.pdf`;
}
