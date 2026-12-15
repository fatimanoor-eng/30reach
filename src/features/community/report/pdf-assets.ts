// Browser side of the report PDF: the fonts from /fonts, the client's logo (wide wordmark if it has one, else the
// square logo) and the highlights' screenshots, all as bytes pdf-lib can embed (PNG / JPEG; WebP and SVG are drawn
// onto a canvas first). Then the file is saved. pdf-lib, fontkit and the layout load only when someone exports.
//
// Only a broken layout or a failed save stops the PDF. A font, logo or screenshot that can't be read is logged in
// the console and left out (standard fonts, initials, a highlight without its screenshot), so a slow or missing file
// never costs the team the whole report. Every hard failure is a PdfExportError naming the step it failed at.
import { supabase } from "../../../lib/supabase";
import type { FrozenReport } from "./report-data";
import type { PdfAssets, PdfImage } from "./report-pdf";
import { SHOTS_BUCKET } from "./report-api";

const FONT_FILES = {
  // TTF copies of the app's .woff2 fonts (same OFL files, converted): a PDF can't hold a .woff2.
  regular: "/fonts/pdf/BDOGrotesk-Regular.ttf",
  medium: "/fonts/pdf/BDOGrotesk-Medium.ttf",
  mono: "/fonts/pdf/DepartureMono-Regular.ttf",
} as const;

/** Where an export stopped: "code" = the PDF code couldn't load (usually the app was updated since the page opened). */
export type PdfStep = "code" | "build" | "save";

export class PdfExportError extends Error {
  readonly step: PdfStep;
  constructor(step: PdfStep, cause: unknown) {
    super(
      `PDF export failed at "${step}": ${cause instanceof Error ? cause.message : String(cause)}`,
      {
        cause,
      },
    );
    this.name = "PdfExportError";
    this.step = step;
  }
}

const log = (what: string, err: unknown) => console.warn(`[report pdf] ${what}`, err);

/** A font file, checked: the app host answers an unknown path with index.html (200), which isn't a font. */
export function isFontFile(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  return tag === "\u0000\u0001\u0000\u0000" || tag === "true" || tag === "OTTO";
}

async function fontOf(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!isFontFile(bytes))
    throw new Error(`${url}: not a font (${res.headers.get("content-type") ?? "no type"})`);
  return bytes;
}

/** The three fonts, or null: the PDF then uses the standard PDF fonts. */
async function loadFonts(): Promise<PdfAssets["fonts"]> {
  try {
    const [regular, medium, mono] = await Promise.all(
      [FONT_FILES.regular, FONT_FILES.medium, FONT_FILES.mono].map(fontOf),
    );
    return { regular, medium, mono };
  } catch (err) {
    log("fonts didn't load; using standard PDF fonts", err);
    return null;
  }
}

/** Width × height of an SVG (attributes, else viewBox): without them a canvas can't size it. */
export function svgSize(svg: string): { w: number; h: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!root) return null;
  const num = (name: string) => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(root);
    return m ? Number(m[1]) : NaN;
  };
  let w = num("width");
  let h = num("height");
  const vb = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(
    root,
  );
  if (vb) {
    const vw = Number(vb[1]);
    const vh = Number(vb[2]);
    if (!(w > 0) && !(h > 0)) [w, h] = [vw, vh];
    else if (!(w > 0)) w = (h * vw) / vh;
    else if (!(h > 0)) h = (w * vh) / vw;
  }
  return w > 0 && h > 0 ? { w, h } : null;
}

/** Any image the browser can show → PNG or JPEG bytes (SVG and WebP through a canvas, at most `max` px wide). */
async function toPdfImage(blob: Blob, max = 1200): Promise<PdfImage> {
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  // By the bytes, not blob.type: storage can answer with a generic type.
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "png" };
  if (head[0] === 0xff && head[1] === 0xd8)
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "jpg" };
  let source: Blob = blob;
  let size: { w: number; h: number } | null = null;
  const text = blob.type.includes("svg") || head[0] === 0x3c ? await blob.text() : "";
  if (/<svg\b/i.test(text)) {
    // An SVG needs a size and its own type to be drawn (Firefox won't draw one without a width and height).
    const s = svgSize(text) ?? { w: 600, h: 200 };
    size = s;
    const sized = text.replace(/<svg\b[^>]*>/i, (root) =>
      root
        .replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "")
        .replace(/^<svg\b/i, `<svg width="${s.w}" height="${s.h}"`),
    );
    source = new Blob([sized], { type: "image/svg+xml" });
  }
  const url = URL.createObjectURL(source);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || size?.w || 600;
    const h = img.naturalHeight || size?.h || 200;
    // Small SVGs are drawn larger, so a 40 px logo stays sharp in print.
    const scale = size ? max / w : Math.min(1, max / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d canvas");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((ok, fail) =>
      canvas.toBlob(
        (b) => (b ? ok(b) : fail(new Error("canvas.toBlob gave nothing"))),
        "image/png",
      ),
    );
    return { bytes: new Uint8Array(await png.arrayBuffer()), type: "png" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A stored image as PDF bytes, or null (logged) when it can't be downloaded or read. */
async function storedImage(bucket: string, path: string, max: number): Promise<PdfImage | null> {
  try {
    const { data, error } = await supabase.storage.from(bucket).download(path);
    if (error) throw error;
    return await toPdfImage(data, max);
  } catch (err) {
    log(`left out ${bucket}/${path}`, err);
    return null;
  }
}

export type PdfClient = {
  id: string;
  initials: string | null;
  brand_color?: string | null;
  logo_path?: string | null;
};

export async function loadPdfAssets(report: FrozenReport, client: PdfClient): Promise<PdfAssets> {
  const fonts = loadFonts();
  // The wide logo isn't in the app's client summary: one small read.
  let wordmark: string | null = null;
  try {
    const { data, error } = await supabase
      .from("clients")
      .select("wordmark_path")
      .eq("id", client.id)
      .maybeSingle();
    if (error) throw error;
    wordmark = (data as { wordmark_path?: string | null } | null)?.wordmark_path ?? null;
  } catch (err) {
    log("couldn't read the client's wide logo", err);
  }
  let clientLogo: PdfAssets["clientLogo"] = null;
  for (const [path, wide] of [
    [wordmark, true],
    [client.logo_path, false],
  ] as const) {
    if (!path) continue;
    const img = await storedImage("client-logos", path, wide ? 800 : 200);
    if (img) {
      clientLogo = { ...img, wide };
      break;
    }
  }
  const shots = new Map<string, PdfImage>();
  await Promise.all(
    [...new Set(report.highlights.map((h) => h.shot).filter((p): p is string => !!p))].map(
      async (path) => {
        const img = await storedImage(SHOTS_BUCKET, path, 1200);
        if (img) shots.set(path, img);
      },
    ),
  );
  return {
    fonts: await fonts,
    clientLogo,
    clientInitials:
      client.initials ||
      report.client
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0])
        .join(""),
    clientColor: client.brand_color,
    shots,
  };
}

/**
 * Build the PDF and save it. Preview (a draft) saves it too, named "…-preview.pdf": opening a tab after the async
 * build would be stopped by pop-up blockers. Throws a PdfExportError.
 */
export async function exportReportPdf(
  report: FrozenReport,
  client: PdfClient,
  preview = false,
): Promise<number> {
  const [mod, assets] = await Promise.all([
    import("./report-pdf").catch((err: unknown) => {
      throw new PdfExportError("code", err);
    }),
    loadPdfAssets(report, client),
  ]);
  let built: { bytes: Uint8Array; pages: number };
  try {
    built = await mod.buildReportPdf(report, assets);
  } catch (err) {
    throw new PdfExportError("build", err);
  }
  try {
    const blob = new Blob([built.bytes as BlobPart], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = mod.pdfFileName(report).replace(/\.pdf$/, preview ? "-preview.pdf" : ".pdf");
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    throw new PdfExportError("save", err);
  }
  return built.pages;
}
