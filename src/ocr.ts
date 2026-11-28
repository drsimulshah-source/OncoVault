// On-device text reading. Tesseract (for photographed pages) and pdf.js (for PDF reports)
// run inside the app from files the app itself serves. Nothing is sent anywhere.
import type { Worker as TWorker } from 'tesseract.js';
import { processImage, ProcessedImage } from './images';

const base = () => new URL('./', window.location.href).href;

let worker: Promise<TWorker> | null = null;
let progressCb: ((p: number) => void) | null = null;

async function getWorker(): Promise<TWorker> {
  if (!worker) {
    worker = (async () => {
      const { createWorker, OEM } = await import('tesseract.js');
      return createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: base() + 'ocr/worker.min.js',
        corePath: base() + 'ocr/',
        langPath: base() + 'ocr/',
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: (m: { status: string; progress: number }) => {
          if (m.status === 'recognizing text') progressCb?.(m.progress);
        }
      });
    })();
    worker.catch(() => (worker = null));
  }
  return worker;
}

/** Reads the text on each page image. onProgress receives 0..1 across all pages. */
export async function readPages(pages: Blob[], onProgress?: (p: number, label: string) => void): Promise<string> {
  onProgress?.(0, 'Starting the text reader…');
  const w = await getWorker();
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    progressCb = (p) => onProgress?.((i + p) / pages.length, `Reading page ${i + 1} of ${pages.length}…`);
    onProgress?.(i / pages.length, `Reading page ${i + 1} of ${pages.length}…`);
    const r = await w.recognize(pages[i]);
    out.push(r.data.text.trim());
  }
  progressCb = null;
  onProgress?.(1, 'Done');
  return out.join('\n\n— page break —\n\n');
}

/** Frees the text reader's memory (about 30 to 60 MB) when it is no longer needed. */
export async function releaseReader() {
  const w = worker;
  worker = null;
  if (w) (await w).terminate().catch(() => undefined);
}

/** Turns a PDF into page images, and takes its text layer when the PDF has one. */
export async function importPdf(file: Blob, onProgress?: (label: string) => void): Promise<{ pages: ProcessedImage[]; text: string }> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    standardFontDataUrl: base() + 'pdfjs/standard_fonts/',
    wasmUrl: base() + 'pdfjs/wasm/',
    isEvalSupported: false,
    enableXfa: false
  }).promise;
  const pages: ProcessedImage[] = [];
  const texts: string[] = [];
  const n = Math.min(doc.numPages, 30);
  for (let i = 1; i <= n; i++) {
    onProgress?.(`Opening page ${i} of ${n}…`);
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 2200 / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    pages.push(await processImage(canvas, 'page'));
    const tc = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const it of tc.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof it.str !== 'string') continue;
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      } else if (it.str && !line.endsWith(' ')) line += ' ';
    }
    if (line) lines.push(line);
    texts.push(lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'));
    page.cleanup();
  }
  await doc.destroy();
  const text = texts.join('\n\n— page break —\n\n');
  return { pages, text: text.replace(/— page break —|\s/g, '').length > 40 ? text : '' };
}

async function readerFiles(): Promise<string[]> {
  const { simd, relaxedSimd } = await import('wasm-feature-detect');
  const core = (await relaxedSimd()) ? 'tesseract-core-relaxedsimd-lstm.wasm.js' : (await simd()) ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
  return ['worker.min.js', core, 'eng.traineddata.gz'].map((f) => base() + 'ocr/' + f);
}

/** True when the text reader is stored on this phone and works without internet. */
export async function readerReady(): Promise<boolean> {
  try {
    const c = await caches.open('ocr-reader-v1');
    for (const u of await readerFiles()) if (!(await c.match(u))) return false;
    return true;
  } catch {
    return false;
  }
}

let preparing: Promise<boolean> | null = null;
/** Downloads the text reader in the background once (about 7 MB), so it is ready offline. */
export function prepareReader(): Promise<boolean> {
  if (!preparing) {
    preparing = (async () => {
      if (await readerReady()) return true;
      if (!navigator.serviceWorker?.controller) return false;
      for (const u of await readerFiles()) {
        const r = await fetch(u);
        if (!r.ok) throw new Error('download failed');
        await r.arrayBuffer();
      }
      return readerReady();
    })().catch(() => {
      preparing = null;
      return false;
    });
  }
  return preparing;
}
