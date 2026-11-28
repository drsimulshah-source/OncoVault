import { ReactNode, useMemo, useState } from 'react';
import { all, get, now, put, softDelete, uid } from '../db';
import { HISTOLOGIES, STATUSES } from '../data';
import { parseHpr } from '../hprParse';
import { SecureImg, Viewer } from '../media';
import { HprReport, PatientStatus, PresentAbsent, Staging } from '../types';
import { Chips, Empty, Field, Header, statusClass, useNav, useStore } from '../ui';
import { addDays, addTask, ageSex, closeTasks, diagnosisText, fmtDate, primaryDiagnosis, today } from '../util';

const T_OPTS = ['X', 'is', '0', '1', '1a', '1b', '1c', '2', '2a', '2b', '3', '3a', '3b', '4', '4a', '4b', '4c', '4d'];
const N_OPTS = ['X', '0', '1', '1a', '1b', '1c', '1mi', '2', '2a', '2b', '2c', '3', '3a', '3b', '3c'];
const GRADES = ['Well differentiated', 'Moderately differentiated', 'Poorly differentiated', 'G1', 'G2', 'G3', 'Not applicable'];
const PA: PresentAbsent[] = ['Present', 'Absent', 'Indeterminate'];
const SPECIMENS = ['Biopsy', 'Core biopsy', 'Excision', 'Resection', 'Frozen section', 'Cytology'] as const;

export function hprSummary(h: HprReport) {
  const nodes = h.nodes_examined || h.nodes_positive ? `nodes ${h.nodes_positive ?? '?'}/${h.nodes_examined ?? '?'}` : '';
  const stage = [h.pt && `${h.yp ? 'yp' : 'p'}T${h.pt}`, h.pn && `${h.pt ? '' : h.yp ? 'yp' : 'p'}N${h.pn}`].filter(Boolean).join(' ');
  const rec = [h.er && `ER ${h.er}`, h.pr && `PR ${h.pr}`, h.her2 && `HER2 ${h.her2}`].filter(Boolean).join(', ');
  return [h.histology, h.margin_status && `margins ${h.margin_status.toLowerCase()}`, nodes, stage, rec].filter(Boolean).join(' · ') || 'No details yet';
}

type Key = keyof HprReport;

/** A form row that shows the "machine-read, verify" mark while a value is unchecked. */
function F({ k, label, children, group, mr }: { k: Key; label: string; children: ReactNode; group?: boolean; mr: Set<string> }) {
  const on = mr.has(k);
  const inner = (
    <>
      <span className="field-label">
        {label}
        {on && <span className="mr-tag">machine-read, verify</span>}
      </span>
      {children}
    </>
  );
  return (
    <div className={on ? 'mr' : ''}>
      {group ? (
        <div className="field" role="group" aria-label={label}>
          {inner}
        </div>
      ) : (
        <label className="field">{inner}</label>
      )}
    </div>
  );
}

export function HprScreen({ patientId, hprId, documentId }: { patientId: string; hprId?: string; documentId?: string }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const existing = hprId ? get('hpr_reports', hprId) : undefined;
  const doc = get('documents', existing?.document_id || documentId || '');
  const dxList = all('diagnoses').filter((d) => d.patient_id === patientId);

  const initial = useMemo<Partial<HprReport>>(() => {
    if (existing) return existing;
    const base: Partial<HprReport> = { date: doc?.date || today(), lab: doc?.lab, diagnosis_id: primaryDiagnosis(patientId)?.id, document_id: doc?.id, specimen_type: doc?.kind === 'FNAC' ? 'Cytology' : undefined };
    if (doc?.text) {
      const g = parseHpr(doc.text);
      if (doc.lab) delete g.lab;
      return { ...base, ...g, machine_read: Object.keys(g) };
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [h, setH] = useState<Partial<HprReport>>(initial);
  const [showAll, setShowAll] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<HprReport | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  if (!p) return <Empty>Patient not found.</Empty>;
  if (saved) return <NextSteps h={saved} />;

  const dx = h.diagnosis_id ? get('diagnoses', h.diagnosis_id) : undefined;
  const system = dx?.system || '';
  const hn = system === 'Head & Neck' || system === 'Skin';
  const breast = system === 'Breast';
  const mr = new Set(h.machine_read || []);
  const set = (k: Key, v: unknown) =>
    setH((x) => ({ ...x, [k]: v === '' ? undefined : v, machine_read: (x.machine_read || []).filter((m) => m !== k) }));
  const text = (k: Key, placeholder?: string, inputMode?: 'decimal' | 'numeric') => (
    <input value={(h[k] as string) || ''} inputMode={inputMode} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
  );

  const save = async () => {
    setErr('');
    if (!h.date) return setErr('Enter the report date.');
    const id = existing?.id || uid();
    let staging_id = existing?.staging_id;
    if ((h.pt || h.pn) && h.diagnosis_id) {
      const prev = staging_id ? get('stagings', staging_id) : undefined;
      const st: Staging = {
        ...(prev || { id: uid(), created_at: now(), edition: 'AJCC 8' }),
        updated_at: now(),
        diagnosis_id: h.diagnosis_id,
        patient_id: patientId,
        kind: h.yp ? 'Post-neoadjuvant' : 'Pathological',
        t: h.pt,
        n: h.pn,
        m: prev?.m,
        date: h.date
      } as Staging;
      await put('stagings', st);
      staging_id = st.id;
    }
    const rec: HprReport = { ...(h as HprReport), id, created_at: existing?.created_at || now(), updated_at: now(), patient_id: patientId, date: h.date, staging_id, verified: !!h.verified };
    await put('hpr_reports', rec);
    if (doc && doc.hpr_id !== id) await put('documents', { ...doc, hpr_id: id });
    if (dx) {
      const patch: Record<string, string> = {};
      if (!dx.histology && h.histology) patch.histology = h.histology;
      if (!dx.grade && h.grade) patch.grade = h.grade;
      if (breast && !dx.biomarkers && (h.er || h.pr || h.her2)) patch.biomarkers = [h.er && `ER ${h.er}`, h.pr && `PR ${h.pr}`, h.her2 && `HER2 ${h.her2}`, h.ki67 && `Ki-67 ${h.ki67}`].filter(Boolean).join(', ');
      if (Object.keys(patch).length) await put('diagnoses', { ...dx, ...patch });
    }
    if (!existing) {
      await closeTasks(patientId, ['HPR pending'], 'HPR entered');
      if (['New OPD', 'Workup ongoing'].includes(p.status) && h.histology && h.histology !== 'Benign') await put('patients', { ...p, status: 'Diagnosis confirmed' });
      setSaved(rec);
    } else {
      nav.toast('HPR updated');
      nav.back();
    }
  };

  return (
    <div className="screen">
      <Header title={existing ? 'Edit HPR' : 'Enter HPR'} sub={`${p.name} · ${ageSex(p)} · ${p.code}`} />
      {doc && (
        <div className="card">
          <div className="card-head">
            <strong>
              {doc.kind} report, {fmtDate(doc.date)}
            </strong>
            {doc.text && (
              <button className="btn small" onClick={() => setShowText(!showText)}>
                {showText ? 'Hide text' : 'Show text'}
              </button>
            )}
          </div>
          {doc.pages.length > 0 && (
            <div className="thumbs small-thumbs">
              {doc.pages.map((pg, i) => (
                <button key={pg.blob_id} className="thumb page" onClick={() => setView(pg.blob_id)}>
                  <SecureImg id={pg.thumb_id} />
                  <span className="thumb-cap">Page {i + 1}</span>
                </button>
              ))}
            </div>
          )}
          {showText && <pre className="tl-text">{doc.text}</pre>}
          {!existing && (h.machine_read || []).length > 0 && (
            <p className="small machine">
              {(h.machine_read || []).length} values were read from the report on this phone and are marked “machine-read, verify”. Check each against the page. Changing a value removes the mark.
            </p>
          )}
          {!existing && doc.text && !(h.machine_read || []).length && <p className="small muted">No values could be picked out of the text automatically. Type or dictate them while looking at the page.</p>}
        </div>
      )}

      <div className="card">
        {dxList.length > 1 && (
          <Field label="Diagnosis this report belongs to">
            <select value={h.diagnosis_id || ''} onChange={(e) => set('diagnosis_id', e.target.value)}>
              {dxList.map((d) => (
                <option key={d.id} value={d.id}>
                  {diagnosisText(d)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!dxList.length && <p className="small muted">No diagnosis is recorded yet, so a pathological stage cannot be added. You can add the diagnosis afterwards.</p>}
        <div className="two">
          <Field label="Report date">
            <input type="date" value={h.date || ''} max={today()} onChange={(e) => set('date', e.target.value)} />
          </Field>
          <F mr={mr} k="report_no" label="Report / lab no.">
            {text('report_no')}
          </F>
        </div>
        <Field label="Lab">
          <input value={h.lab || ''} onChange={(e) => set('lab', e.target.value)} />
        </Field>
        <F mr={mr} k="specimen_type" label="Specimen type" group>
          <Chips options={SPECIMENS} value={h.specimen_type} onChange={(v) => set('specimen_type', v)} />
        </F>
        <F mr={mr} k="specimen" label="Specimen">
          {text('specimen', 'e.g. Composite resection with MRND')}
        </F>
        <F mr={mr} k="histology" label="Histology">
          <input list="hpr-hist" value={h.histology || ''} onChange={(e) => set('histology', e.target.value)} />
          <datalist id="hpr-hist">
            {HISTOLOGIES.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          {dx?.histology && h.histology && dx.histology !== h.histology && (
            <span className="conflict">
              Recorded diagnosis says <b>{dx.histology}</b>.{' '}
              <button className="link-btn" onClick={() => set('histology', dx.histology)}>
                Use that
              </button>
            </span>
          )}
        </F>
        <F mr={mr} k="grade" label="Grade" group>
          <Chips options={GRADES} value={h.grade} onChange={(v) => set('grade', v)} />
        </F>
        <div className="two">
          <F mr={mr} k="tumour_size" label="Tumour size">
            {text('tumour_size', 'e.g. 3.2 x 2 x 1.5 cm')}
          </F>
          {(hn || showAll) && (
            <F mr={mr} k="doi_mm" label="Depth of invasion (mm)">
              {text('doi_mm', '', 'decimal')}
            </F>
          )}
        </div>
        <F mr={mr} k="lvi" label="Lymphovascular invasion" group>
          <Chips options={PA} value={h.lvi} onChange={(v) => set('lvi', v)} />
        </F>
        <F mr={mr} k="pni" label="Perineural invasion" group>
          <Chips options={PA} value={h.pni} onChange={(v) => set('pni', v)} />
        </F>
        <F mr={mr} k="margin_status" label="Margins" group>
          <Chips options={['Free', 'Close', 'Involved'] as const} value={h.margin_status} onChange={(v) => set('margin_status', v)} />
        </F>
        <F mr={mr} k="closest_margin_mm" label="Closest margin (mm)">
          {text('closest_margin_mm', '', 'decimal')}
        </F>
        <div className="two">
          <F mr={mr} k="nodes_positive" label="Nodes positive">
            {text('nodes_positive', '', 'numeric')}
          </F>
          <F mr={mr} k="nodes_examined" label="Nodes examined">
            {text('nodes_examined', '', 'numeric')}
          </F>
        </div>
        <F mr={mr} k="ene" label="Extranodal extension" group>
          <Chips options={PA} value={h.ene} onChange={(v) => set('ene', v)} />
        </F>
        <div className="two">
          <F mr={mr} k="pt" label={`${h.yp ? 'yp' : 'p'}T`}>
            <select value={h.pt || ''} onChange={(e) => set('pt', e.target.value)}>
              <option value="">—</option>
              {T_OPTS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </F>
          <F mr={mr} k="pn" label={`${h.yp ? 'yp' : 'p'}N`}>
            <select value={h.pn || ''} onChange={(e) => set('pn', e.target.value)}>
              <option value="">—</option>
              {N_OPTS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </F>
        </div>
        <label className="check">
          <input type="checkbox" checked={!!h.yp} onChange={(e) => set('yp', e.target.checked)} /> After neoadjuvant treatment (yp)
        </label>
        {(breast || showAll) && (
          <>
            <div className="two">
              <F mr={mr} k="er" label="ER">
                {text('er', 'e.g. Positive 90%')}
              </F>
              <F mr={mr} k="pr" label="PR">
                {text('pr')}
              </F>
            </div>
            <div className="two">
              <F mr={mr} k="her2" label="HER2">
                {text('her2', '0 / 1+ / 2+ / 3+')}
              </F>
              <F mr={mr} k="ki67" label="Ki-67">
                {text('ki67', 'e.g. 20%')}
              </F>
            </div>
          </>
        )}
        <F mr={mr} k="biomarkers" label="Other IHC / biomarkers">
          {text('biomarkers')}
        </F>
        <F mr={mr} k="molecular" label="Molecular findings">
          {text('molecular')}
        </F>
        <Field label="Comments">
          <textarea rows={3} value={h.comments || ''} onChange={(e) => set('comments', e.target.value)} />
        </Field>
        {!showAll && !(hn && breast) && (
          <button className="btn ghost block" onClick={() => setShowAll(true)}>
            Show all fields
          </button>
        )}
      </div>
      <label className="check card">
        <input type="checkbox" checked={!!h.verified} onChange={(e) => setH((x) => ({ ...x, verified: e.target.checked, machine_read: e.target.checked ? [] : x.machine_read }))} />
        <span>I have checked these values against the report</span>
      </label>
      {err && <p className="err">{err}</p>}
      {existing && (
        <button
          className="btn danger block"
          onClick={async () => {
            if (!confirm('Remove this HPR? It can be restored from the audit log.')) return;
            await softDelete('hpr_reports', existing.id);
            nav.back();
          }}
        >
          Remove HPR
        </button>
      )}
      <div className="sticky-save">
        <button className="btn primary block big" onClick={save}>
          {h.pt || h.pn ? 'Save HPR and pathological stage' : 'Save HPR'}
        </button>
      </div>
      {view && <Viewer id={view} onClose={() => setView(null)} />}
    </div>
  );
}

function NextSteps({ h }: { h: HprReport }) {
  useStore();
  const nav = useNav();
  const p = get('patients', h.patient_id)!;
  const [done, setDone] = useState<string[]>([]);
  const mark = (k: string) => setDone((d) => [...d, k]);
  return (
    <div className="screen">
      <Header title="HPR saved" sub={`${p.name} · ${ageSex(p)}`} />
      <div className="card">
        <strong>{hprSummary(h)}</strong>
        {h.staging_id && <p className="small muted">A {h.yp ? 'post-neoadjuvant' : 'pathological'} stage was added. The clinical stage is kept.</p>}
        {!h.verified && <p className="small machine">Not yet marked as checked against the report. You can open it again from the patient's Reports tab.</p>}
      </div>
      <h2 className="sec">Next steps</h2>
      <div className="list">
        <button className="row" disabled={done.includes('call')} onClick={async () => { await addTask({ patient_id: p.id, type: 'Call', due_date: addDays(today(), 1), reason: 'Report discussion' }); mark('call'); }}>
          <div className="row-main">
            <div className="row-title">{done.includes('call') ? '✓ ' : ''}📞 Call reminder: report discussion (tomorrow)</div>
          </div>
        </button>
        <button className="row" disabled={done.includes('mdt')} onClick={async () => { await addTask({ patient_id: p.id, type: 'MDT', due_date: addDays(today(), 3) }); mark('mdt'); }}>
          <div className="row-main">
            <div className="row-title">{done.includes('mdt') ? '✓ ' : ''}👥 MDT reminder (in 3 days)</div>
          </div>
        </button>
        <div className="row static">
          <div className="row-main">
            <div className="row-title">Patient status</div>
          </div>
          <select className={'status ' + statusClass(p.status)} value={p.status} onChange={(e) => put('patients', { ...p, status: e.target.value as PatientStatus })}>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      <button className="btn primary block big" onClick={() => nav.replace({ name: 'patient', id: p.id, tab: 'reports' })}>
        Done
      </button>
    </div>
  );
}
