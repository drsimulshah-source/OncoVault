import { useEffect, useRef, useState } from 'react';
import { all, get, getBlob, now, put, putBlob, softDelete, uid } from '../db';
import { isPdf, processImage, ProcessedImage } from '../images';
import { BlobImg, Camera, SecureImg, Viewer } from '../media';
import { importPdf, readPages, releaseReader } from '../ocr';
import { ReportDoc, ReportKind } from '../types';
import { Chips, Empty, Field, Header, useNav, useStore } from '../ui';
import { ageSex, closeTasks, fmtDate, today } from '../util';
import { hprSummary } from './Hpr';

export const REPORT_KINDS: ReportKind[] = ['HPR', 'FNAC', 'CT', 'MRI', 'PET-CT', 'USG', 'Mammogram', 'Endoscopy', 'Bloods', 'Discharge summary', 'Referral letter', 'Other'];
const PATH_KINDS: ReportKind[] = ['HPR', 'FNAC'];

function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div className="progress">
      <div className="progress-bar">
        <span style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      <div className="small muted">{label}</div>
    </div>
  );
}

export function ReportNew({ patientId, kind: initialKind }: { patientId: string; kind?: ReportKind }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const [kind, setKind] = useState<ReportKind | undefined>(initialKind);
  const [date, setDate] = useState(today());
  const [lab, setLab] = useState('');
  const [notes, setNotes] = useState('');
  const [pages, setPages] = useState<ProcessedImage[]>([]);
  const [text, setText] = useState('');
  const [source, setSource] = useState<ReportDoc['text_source']>();
  const [camera, setCamera] = useState(false);
  const [prog, setProg] = useState<{ v: number; label: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoRead = useRef(false);

  useEffect(() => () => void releaseReader(), []);

  const runOcr = async (pg = pages) => {
    if (!pg.length) return;
    setErr('');
    try {
      const t = await readPages(
        pg.map((x) => x.full),
        (v, label) => setProg({ v, label })
      );
      setText(t);
      setSource('ocr');
    } catch (e) {
      setErr('The text reader could not start: ' + (e as Error).message);
    } finally {
      setProg(null);
    }
  };

  const addPages = (more: ProcessedImage[], pdfText?: string) => {
    const all = [...pages, ...more];
    setPages(all);
    if (pdfText) {
      setText((t) => (t ? t + '\n\n' : '') + pdfText);
      setSource('pdf');
    } else if (kind && PATH_KINDS.includes(kind) && !text && !autoRead.current) {
      autoRead.current = true;
      runOcr(all);
    }
  };

  const fromFiles = async (files: FileList | null) => {
    setErr('');
    const out: ProcessedImage[] = [];
    let pdfText = '';
    for (const f of Array.from(files || [])) {
      try {
        if (isPdf(f)) {
          setProg({ v: 0, label: 'Opening PDF…' });
          const r = await importPdf(f, (label) => setProg({ v: 0.5, label }));
          out.push(...r.pages);
          pdfText += r.text;
        } else if (f.type.startsWith('image/')) {
          out.push(await processImage(f, 'page'));
        }
      } catch (e) {
        setErr(`Could not open ${f.name}: ${(e as Error).message}`);
      }
    }
    setProg(null);
    if (out.length) addPages(out, pdfText || undefined);
  };

  if (!p) return <Empty>Patient not found.</Empty>;
  if (camera)
    return (
      <Camera
        patient={p}
        mode="page"
        title={kind ? `${kind} report` : 'Report'}
        onCancel={() => setCamera(false)}
        onDone={(s) => {
          setCamera(false);
          addPages(s);
        }}
      />
    );

  const save = async () => {
    setErr('');
    if (!kind) return setErr('Choose the type of report.');
    if (!pages.length && !text.trim()) return setErr('Add at least one page, or type the report text.');
    setBusy(true);
    try {
      const refs = [];
      for (const pg of pages) refs.push({ blob_id: await putBlob(pg.full), thumb_id: await putBlob(pg.thumb), width: pg.width, height: pg.height });
      const doc: ReportDoc = {
        id: uid(),
        created_at: now(),
        updated_at: now(),
        patient_id: patientId,
        kind,
        date,
        lab: lab.trim() || undefined,
        notes: notes.trim() || undefined,
        pages: refs,
        text: text.trim() || undefined,
        text_source: text.trim() ? source || 'typed' : undefined
      };
      await put('documents', doc);
      if (!PATH_KINDS.includes(kind)) await closeTasks(patientId, ['Report pending'], `${kind} report added`);
      nav.toast('Report saved');
      if (PATH_KINDS.includes(kind)) nav.replace({ name: 'hpr', patientId, documentId: doc.id });
      else nav.replace({ name: 'patient', id: patientId, tab: 'reports' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header title="Capture report" sub={`${p.name} · ${ageSex(p)} · ${p.code}`} />
      <div className="banner-patient">
        <strong>{p.name}</strong> <span className="small">{ageSex(p)} · {p.code}</span>
      </div>
      <div className="card">
        <Field label="Type of report *" group>
          <Chips options={REPORT_KINDS} value={kind} onChange={(v) => setKind(v as ReportKind)} />
        </Field>
        <div className="two">
          <Field label="Report date">
            <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} />
          </Field>
          <Field label="Lab / centre">
            <input value={lab} onChange={(e) => setLab(e.target.value)} />
          </Field>
        </div>
      </div>

      <h2 className="sec">Pages ({pages.length})</h2>
      <div className="thumbs">
        {pages.map((s, i) => (
          <div key={i} className="thumb page">
            <BlobImg blob={s.thumb} />
            <span className="thumb-cap">Page {i + 1}</span>
            <button className="thumb-x" onClick={() => setPages((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="two">
        <button className="btn primary" onClick={() => setCamera(true)}>
          📷 Photograph pages
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          📄 PDF or image file
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" multiple hidden onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
      <p className="hint">A PDF from the lab or WhatsApp is best: its text is taken exactly. Save it to Files first, then choose it here.</p>

      {prog && <Progress value={prog.v} label={prog.label} />}
      {err && <p className="err">{err}</p>}

      <div className="card">
        <div className="card-head">
          <strong>Report text</strong>
          {pages.length > 0 && !prog && (
            <button className="btn small" onClick={() => runOcr()}>
              {text ? 'Read again' : '🔎 Read text on this phone'}
            </button>
          )}
        </div>
        {source === 'ocr' && <p className="small machine">Machine-read on this phone. Check it against the page before relying on it.</p>}
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="The text appears here after reading. You can also type or dictate the key lines." />
        <Field label="Your notes">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="sticky-save">
        <button className="btn primary block big" disabled={busy || !!prog} onClick={save}>
          {busy ? 'Encrypting…' : kind && PATH_KINDS.includes(kind) ? 'Save and fill the HPR form' : 'Save report'}
        </button>
      </div>
    </div>
  );
}

export function ReportScreen({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const d = get('documents', id);
  const [view, setView] = useState<string | null>(null);
  const [editText, setEditText] = useState<string | null>(null);
  const [prog, setProg] = useState<{ v: number; label: string } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => () => void releaseReader(), []);
  if (!d) return <Empty>Report not found.</Empty>;
  const p = get('patients', d.patient_id);
  const hpr = d.hpr_id ? get('hpr_reports', d.hpr_id) : all('hpr_reports').find((h) => h.document_id === d.id);

  const read = async () => {
    setErr('');
    try {
      const blobs = [];
      for (const pg of d.pages) {
        const b = await getBlob(pg.blob_id);
        if (b) blobs.push(b);
      }
      const text = await readPages(blobs, (v, label) => setProg({ v, label }));
      await put('documents', { ...d, text, text_source: 'ocr' });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setProg(null);
    }
  };

  return (
    <div className="screen">
      <Header title={`${d.kind} report`} sub={`${p?.name || ''} · ${fmtDate(d.date)}${d.lab ? ' · ' + d.lab : ''}`} />
      {d.pages.length > 0 && (
        <div className="thumbs">
          {d.pages.map((pg, i) => (
            <button key={pg.blob_id} className="thumb page" onClick={() => setView(pg.blob_id)}>
              <SecureImg id={pg.thumb_id} />
              <span className="thumb-cap">Page {i + 1}</span>
            </button>
          ))}
        </div>
      )}
      {PATH_KINDS.includes(d.kind) &&
        (hpr ? (
          <button className="row" onClick={() => nav.go({ name: 'hpr', patientId: d.patient_id, hprId: hpr.id })}>
            <div className="row-main">
              <div className="row-title">HPR entered{hpr.verified ? ' ✓' : ' (not yet verified)'}</div>
              <div className="row-sub">{hprSummary(hpr)}</div>
            </div>
          </button>
        ) : (
          <button className="btn primary block" onClick={() => nav.go({ name: 'hpr', patientId: d.patient_id, documentId: d.id })}>
            Fill the HPR form from this report
          </button>
        ))}
      {prog && <Progress value={prog.v} label={prog.label} />}
      {err && <p className="err">{err}</p>}
      <div className="card">
        <div className="card-head">
          <strong>Text</strong>
          {editText === null ? (
            <button className="btn small" onClick={() => setEditText(d.text || '')}>
              Edit
            </button>
          ) : (
            <button
              className="btn small primary"
              onClick={async () => {
                await put('documents', { ...d, text: editText.trim() || undefined, text_source: d.text_source || 'typed' });
                setEditText(null);
              }}
            >
              Save
            </button>
          )}
        </div>
        {d.text_source === 'ocr' && <p className="small machine">Machine-read on this phone. Check against the page.</p>}
        {d.text_source === 'pdf' && <p className="small muted">Taken from the PDF's own text.</p>}
        {editText !== null ? (
          <textarea rows={12} value={editText} onChange={(e) => setEditText(e.target.value)} />
        ) : d.text ? (
          <pre className="tl-text">{d.text}</pre>
        ) : (
          <p className="muted small">No text yet.</p>
        )}
        {d.pages.length > 0 && !prog && editText === null && (
          <button className="btn block" onClick={read}>
            🔎 {d.text ? 'Read the pages again' : 'Read text on this phone'}
          </button>
        )}
        {d.notes && <p>Notes: {d.notes}</p>}
      </div>
      <button
        className="btn danger block"
        onClick={async () => {
          if (!confirm('Remove this report? It can be restored from the audit log.')) return;
          await softDelete('documents', d.id);
          nav.back();
        }}
      >
        Remove report
      </button>
      {view && <Viewer id={view} onClose={() => setView(null)} />}
    </div>
  );
}

export function ReportsList({ patientId }: { patientId: string }) {
  useStore();
  const nav = useNav();
  const hprs = all('hpr_reports')
    .filter((h) => h.patient_id === patientId)
    .sort((a, b) => b.date.localeCompare(a.date));
  const docs = all('documents')
    .filter((d) => d.patient_id === patientId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  return (
    <div>
      <div className="row-actions">
        <button className="btn small" onClick={() => nav.go({ name: 'report-new', patientId })}>
          📄 Capture report
        </button>
        <button className="btn small" onClick={() => nav.go({ name: 'hpr', patientId })}>
          🔬 Enter HPR
        </button>
      </div>
      <h3 className="sub-sec">HPR ({hprs.length})</h3>
      {hprs.length === 0 ? (
        <Empty>No HPR entered yet.</Empty>
      ) : (
        <div className="list">
          {hprs.map((h) => (
            <button key={h.id} className="row" onClick={() => nav.go({ name: 'hpr', patientId, hprId: h.id })}>
              <div className="row-main">
                <div className="row-title">
                  {fmtDate(h.date)} · {h.specimen_type || 'HPR'}
                  {!h.verified && <span className="pill warn-pill">verify</span>}
                </div>
                <div className="row-sub">{hprSummary(h)}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      <h3 className="sub-sec">Reports ({docs.length})</h3>
      {docs.length === 0 ? (
        <Empty>No reports captured yet.</Empty>
      ) : (
        <div className="list">
          {docs.map((d) => (
            <button key={d.id} className="row" onClick={() => nav.go({ name: 'report', id: d.id })}>
              {d.pages[0] ? <SecureImg id={d.pages[0].thumb_id} className="row-thumb" /> : <span className="row-thumb">📄</span>}
              <div className="row-main">
                <div className="row-title">
                  {d.kind} <span className="muted">{fmtDate(d.date)}</span>
                </div>
                <div className="row-sub">
                  {[d.lab, `${d.pages.length} page${d.pages.length === 1 ? '' : 's'}`, d.text ? 'text read' : ''].filter(Boolean).join(' · ')}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

