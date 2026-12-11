// LinkedIn documents (round 2, 11 Dec): pdf.js (pdfjs-dist), loaded only when a PDF is added or shown. Pages are
// drawn at preview size (the phone is ~300 px wide), never at full resolution, to keep it light.
import type { PDFDocumentProxy } from "pdfjs-dist";

let lib: Promise<typeof import("pdfjs-dist")> | null = null;

/** pdf.js and its worker, loaded once. */
function loadPdfJs() {
  lib ??= Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  });
  return lib;
}

/** Open a PDF from a URL (signed or local) or its bytes. */
export async function openPdf(source: string | ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument(
    typeof source === "string" ? { url: source } : { data: new Uint8Array(source) },
  );
  return task.promise;
}

/** Page count and the first page's shape (points), for the checks and the document card. */
export async function readPdf(
  file: Blob,
): Promise<{ pages: number; width: number; height: number }> {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    const page = await doc.getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    return { pages: doc.numPages, width: Math.round(width), height: Math.round(height) };
  } finally {
    void doc.loadingTask.destroy();
  }
}

/**
 * Draw a page `width` CSS pixels wide (times the screen's pixel ratio, at most 2) into the canvas. pdf.js can't
 * draw twice on one canvas at once, so the returned `cancel` stops this draw when a newer one starts.
 */
export function drawPage(
  doc: PDFDocumentProxy,
  n: number,
  canvas: HTMLCanvasElement,
  width: number,
): { done: Promise<void>; cancel: () => void } {
  let task: { cancel: () => void; promise: Promise<void> } | null = null;
  let cancelled = false;
  const done = (async () => {
    const page = await doc.getPage(n);
    if (cancelled) throw new Error("cancelled");
    const base = page.getViewport({ scale: 1 });
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const viewport = page.getViewport({ scale: (width / base.width) * ratio });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    task = page.render({ canvas, viewport });
    await task.promise;
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}
