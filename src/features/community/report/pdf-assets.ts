// Browser side of the report PDF: the fonts from /fonts, the client's logo (wide wordmark if it has one, else the
// square logo) and the highlights' screenshots, all as bytes pdf-lib can embed (PNG / JPEG; WebP and SVG are drawn
// onto a canvas first). Then the file is saved. pdf-lib, fontkit and the layout load only when someone exports.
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

async function bytesOf(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch_failed_${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Any image the browser can show → PNG or JPEG bytes (SVG and WebP through a canvas, at most `max` px wide). */
async function toPdfImage(blob: Blob, max = 1200): Promise<PdfImage> {
  if (blob.type === "image/png")
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "png" };
  if (blob.type === "image/jpeg")
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "jpg" };
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 600;
    const h = img.naturalHeight || 200;
    const scale = Math.min(1, max / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((ok, fail) =>
      canvas.toBlob((b) => (b ? ok(b) : fail(new Error("canvas"))), "image/png"),
    );
    return { bytes: new Uint8Array(await png.arrayBuffer()), type: "png" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function download(bucket: string, path: string): Promise<Blob | null> {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  return error ? null : data;
}

export type PdfClient = {
  id: string;
  initials: string | null;
  brand_color?: string | null;
  logo_path?: string | null;
};

export async function loadPdfAssets(report: FrozenReport, client: PdfClient): Promise<PdfAssets> {
  const [regular, medium, mono] = await Promise.all(
    [FONT_FILES.regular, FONT_FILES.medium, FONT_FILES.mono].map(bytesOf),
  );
  // The wide logo isn't in the app's client summary: one small read.
  const { data: row } = await supabase
    .from("clients")
    .select("wordmark_path")
    .eq("id", client.id)
    .maybeSingle();
  const wordmark = (row as { wordmark_path?: string | null } | null)?.wordmark_path ?? null;
  let clientLogo: PdfAssets["clientLogo"] = null;
  for (const [path, wide] of [
    [wordmark, true],
    [client.logo_path, false],
  ] as const) {
    if (!path) continue;
    const blob = await download("client-logos", path);
    if (!blob) continue;
    try {
      clientLogo = { ...(await toPdfImage(blob, wide ? 800 : 200)), wide };
      break;
    } catch {
      /* try the next one */
    }
  }
  const shots = new Map<string, PdfImage>();
  await Promise.all(
    report.highlights
      .map((h) => h.shot)
      .filter((p): p is string => !!p)
      .map(async (path) => {
        const blob = await download(SHOTS_BUCKET, path);
        if (!blob) return;
        try {
          shots.set(path, await toPdfImage(blob));
        } catch {
          /* the highlight goes in without its screenshot */
        }
      }),
  );
  return {
    fonts: { regular, medium, mono },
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
 * build would be stopped by pop-up blockers.
 */
export async function exportReportPdf(
  report: FrozenReport,
  client: PdfClient,
  preview = false,
): Promise<number> {
  const [{ buildReportPdf, pdfFileName }, assets] = await Promise.all([
    import("./report-pdf"),
    loadPdfAssets(report, client),
  ]);
  const { bytes, pages } = await buildReportPdf(report, assets);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = pdfFileName(report).replace(/\.pdf$/, preview ? "-preview.pdf" : ".pdf");
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return pages;
}
