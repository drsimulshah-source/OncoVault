// Copies the on-device text reader (Tesseract) and PDF reader (pdf.js) files into public/,
// so the app serves them itself and never fetches anything from another site.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const nm = 'node_modules';
const ocr = 'public/ocr';
rmSync(ocr, { recursive: true, force: true });
mkdirSync(ocr, { recursive: true });
cpSync(join(nm, 'tesseract.js/dist/worker.min.js'), join(ocr, 'worker.min.js'));
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  cpSync(join(nm, 'tesseract.js-core', f), join(ocr, f));
}
cpSync(join(nm, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), join(ocr, 'eng.traineddata.gz'));

const pdf = 'public/pdfjs';
rmSync(pdf, { recursive: true, force: true });
mkdirSync(join(pdf, 'standard_fonts'), { recursive: true });
mkdirSync(join(pdf, 'wasm'), { recursive: true });
for (const f of readdirSync(join(nm, 'pdfjs-dist/standard_fonts'))) cpSync(join(nm, 'pdfjs-dist/standard_fonts', f), join(pdf, 'standard_fonts', f));
for (const f of readdirSync(join(nm, 'pdfjs-dist/wasm'))) if (f.endsWith('.wasm') || f.endsWith('.js')) cpSync(join(nm, 'pdfjs-dist/wasm', f), join(pdf, 'wasm', f));
console.log('Copied OCR and PDF reader files into public/');
