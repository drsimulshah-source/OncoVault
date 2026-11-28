import { useEffect, useRef, useState } from 'react';
import { now, put, putBlob, uid } from '../db';
import { isPdf, processImage, ProcessedImage } from '../images';
import { BlobImg, Camera } from '../media';
import { importPdf, readPages, releaseReader } from '../ocr';
import { Patient, ReportDoc, ReportKind } from '../types';

export interface ScanResult {
  pages: ProcessedImage[];
  text: string;
  source: 'ocr' | 'pdf';
}

/** Photograph or upload notes, read them on the phone, and hand the text back to the form. */
export function ScanCard({ patient, kind, title, label, autoOpen, onResult }: { patient?: Patient; kind: ReportKind; label?: string; title: string; autoOpen?: boolean; onResult: (r: ScanResult) => void }) {
  const [camera, setCamera] = useState(!!autoOpen);
  const [prog, setProg] = useState<{ v: number; label: string } | null>(null);
  const [err, setErr] = useState('');
  const [pages, setPages] = useState<ProcessedImage[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => void releaseReader(), []);

  const read = async (pg: ProcessedImage[], pdfText?: string) => {
    setErr('');
    setPages(pg);
    try {
      let text = pdfText || '';
      let source: ScanResult['source'] = 'pdf';
      if (!text) {
        source = 'ocr';
        text = await readPages(
          pg.map((p) => p.full),
          (v, label) => setProg({ v, label })
        );
      }
      onResult({ pages: pg, text, source });
    } catch (e) {
      setErr('Could not read the text: ' + (e as Error).message);
    } finally {
      setProg(null);
    }
  };

  const fromFiles = async (files: FileList | null) => {
    const out: ProcessedImage[] = [];
    let pdfText = '';
    setErr('');
    for (const f of Array.from(files || [])) {
      try {
        if (isPdf(f)) {
          setProg({ v: 0.1, label: 'Opening PDF…' });
          const r = await importPdf(f, (label) => setProg({ v: 0.3, label }));
          out.push(...r.pages);
          pdfText += r.text;
        } else if (f.type.startsWith('image/')) {
          setProg({ v: 0.05, label: 'Preparing image…' });
          out.push(await processImage(f, 'page'));
        }
      } catch (e) {
        setErr(`Could not open ${f.name}: ${(e as Error).message}`);
      }
    }
    setProg(null);
    if (out.length) read(out, pdfText || undefined);
  };

  if (camera)
    return (
      <Camera
        patient={patient}
        mode="page"
        title={title}
        onCancel={() => setCamera(false)}
        onDone={(s) => {
          setCamera(false);
          read(s);
        }}
      />
    );

  return (
    <div className="card scan-card">
      <strong>📷 Fill from a photo of the {label || (kind === 'OPD notes' ? 'OPD sheet' : 'operation notes')}</strong>
      <p className="small muted">Read on this phone. Printed or typed notes read well; handwriting usually does not. Every filled box is marked for you to check.</p>
      {pages.length > 0 && !prog && (
        <div className="thumbs small-thumbs">
          {pages.map((p, i) => (
            <div key={i} className="thumb page">
              <BlobImg blob={p.thumb} />
            </div>
          ))}
        </div>
      )}
      {prog ? (
        <div className="progress">
          <div className="progress-bar">
            <span style={{ width: `${Math.round(prog.v * 100)}%` }} />
          </div>
          <div className="small muted">{prog.label}</div>
        </div>
      ) : (
        <div className="two">
          <button className="btn primary" onClick={() => setCamera(true)}>
            📷 Camera
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            🖼️ Upload photo / PDF
          </button>
        </div>
      )}
      {err && <p className="err">{err}</p>}
      <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" multiple hidden onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

/** Keeps the photographed notes with the patient's reports, encrypted. */
export async function saveScan(patientId: string, kind: ReportKind, date: string, scan: ScanResult): Promise<string> {
  const refs = [];
  for (const pg of scan.pages) refs.push({ blob_id: await putBlob(pg.full), thumb_id: await putBlob(pg.thumb), width: pg.width, height: pg.height });
  const doc: ReportDoc = { id: uid(), created_at: now(), updated_at: now(), patient_id: patientId, kind, date, pages: refs, text: scan.text.trim() || undefined, text_source: scan.text.trim() ? scan.source : undefined };
  await put('documents', doc);
  return doc.id;
}

/** Wraps a form row: highlights it and shows "machine-read, verify" until the value is changed. */
export function MR({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <div className={on ? 'mr mr-row' : ''}>{children}</div>;
}
