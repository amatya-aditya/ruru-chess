/**
 * Mozilla's pdf.js for viewing PDFs alongside the board (PdfPanel). Lazy-loaded only when a PDF is opened and
 * works offline: the worker is bundled by Vite (dist/web/assets), while CMaps, standard fonts,
 * and wasm decoders (JBIG2 / JPX images in scans) are served by the local server (/api/pdfjs/…).
 */
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

let lib: Promise<typeof import('pdfjs-dist')> | null = null;

function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  lib ??= import('pdfjs-dist').then(
    (m) => {
      m.GlobalWorkerOptions.workerSrc = workerUrl;
      return m;
    },
    (e: unknown) => {
      lib = null;
      throw e;
    },
  );
  return lib;
}

/** Open from raw file bytes (pdf.js transfers ownership: the buffer becomes detached/empty afterwards). */
export async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs();
  // absolute URLs: read by the worker, which has a different base URL than the page
  const at = (dir: string) => new URL(`/api/pdfjs/${dir}/`, location.href).href;
  return pdfjs.getDocument({ data, cMapUrl: at('cmaps'), standardFontDataUrl: at('standard_fonts'), wasmUrl: at('wasm') }).promise;
}
