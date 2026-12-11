// Review media in the browser (Part 1, 10 Dec). Images: resized to ≤ 1600 px on the long side and saved as
// JPEG 0.85, with no size cap (CLAUDE.md rule 8: review uploads keep quality, so the client sees the real post).
// Videos are stored as they are; we only read their size.
import { fitWithin } from "../ideas/compress-image";
import { JPEG_QUALITY, MAX_IMAGE_SIDE } from "./review-rules";

export type Prepared = { blob: Blob; width: number | null; height: number | null };

/** PNG / JPG / WebP → JPEG ≤ 1600 px, quality 0.85 (transparent areas become white). */
export async function prepareImage(file: File): Promise<Prepared> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`${file.name} couldn’t be read as an image.`);
  }
  const size = fitWithin(bitmap.width, bitmap.height, MAX_IMAGE_SIDE);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can’t resize images.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) throw new Error(`${file.name} couldn’t be saved as a JPEG.`);
  return { blob, width: size.width, height: size.height };
}

/**
 * A video as it is, with its size when the browser can read it (5 s at most). Some browsers can't decode
 * some files (e.g. HEVC .mov in Chrome): the size is then unknown and the cover check says so.
 */
export async function prepareVideo(file: File): Promise<Prepared> {
  const url = URL.createObjectURL(file);
  try {
    const size = await new Promise<{ width: number | null; height: number | null }>((resolve) => {
      const video = document.createElement("video");
      const done = (width: number | null, height: number | null) => {
        clearTimeout(timer);
        video.removeAttribute("src");
        resolve({ width, height });
      };
      const timer = setTimeout(() => done(null, null), 5000);
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = () => done(video.videoWidth || null, video.videoHeight || null);
      video.onerror = () => done(null, null);
      video.src = url;
    });
    return { blob: file, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A PDF as it is (≤ 20 MB), with its page count and first page's shape, read with pdf.js (loaded now). */
export async function preparePdf(file: File): Promise<Prepared & { pages: number | null }> {
  try {
    const { readPdf } = await import("./pdf");
    const { pages, width, height } = await readPdf(file);
    return { blob: file, width, height, pages };
  } catch {
    throw new Error(`${file.name} couldn’t be read as a PDF.`);
  }
}
