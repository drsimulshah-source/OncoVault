import { useMemo, useState } from 'react';
import { all, get, now, put, softDelete, uid } from '../db';
import { parseOperative } from '../notesParse';
import { Surgery, SurgeryRole } from '../types';
import { Chips, Empty, Field, Header, useNav, useStore } from '../ui';
import { addDays, addTask, ageSex, diagnosisText, fmtDate, primaryDiagnosis, today } from '../util';
import { MR, saveScan, ScanCard, ScanResult } from './Scan';

const PROCEDURES = [
  'Wide local excision',
  'Composite resection',
  'Hemiglossectomy',
  'Partial glossectomy',
  'Marginal mandibulectomy',
  'Segmental mandibulectomy',
  'Maxillectomy',
  'Modified radical neck dissection',
  'Selective neck dissection (I–III)',
  'Selective neck dissection (I–IV)',
  'Total thyroidectomy',
  'Hemithyroidectomy',
  'Parotidectomy',
  'Total laryngectomy',
  'Modified radical mastectomy',
  'Breast conservation surgery',
  'Sentinel lymph node biopsy',
  'Axillary lymph node dissection',
  'Oesophagectomy',
  'Gastrectomy',
  'Whipple procedure',
  'Right hemicolectomy',
  'Anterior resection',
  'Abdominoperineal resection',
  'Staging laparoscopy',
  'Excision biopsy',
  'Incision biopsy',
  'Tracheostomy'
];
const ROLES: SurgeryRole[] = ['Primary surgeon', 'Assisted', 'Supervised', 'Joint'];

type K = keyof Surgery;
const TEXT_FIELDS: { k: K; label: string; rows: number; ph?: string }[] = [
  { k: 'indication', label: 'Indication / diagnosis', rows: 1 },
  { k: 'anaesthesia', label: 'Anaesthesia', rows: 1, ph: 'GA with nasotracheal intubation' },
  { k: 'approach', label: 'Incision / approach', rows: 1 },
  { k: 'neck_dissection', label: 'Neck dissection', rows: 1, ph: 'e.g. Left MRND type I, levels I–V' },
  { k: 'reconstruction', label: 'Reconstruction', rows: 1, ph: 'e.g. PMMC flap, free fibula, primary closure' },
  { k: 'findings', label: 'Findings', rows: 3 },
  { k: 'steps', label: 'Procedure details', rows: 4 },
  { k: 'specimen', label: 'Specimens sent', rows: 1 },
  { k: 'drains', label: 'Drains', rows: 1, ph: 'e.g. 2 suction drains, 14 Fr' },
  { k: 'complications', label: 'Intra-op events / complications', rows: 1 },
  { k: 'notes', label: 'Post-op plan / notes', rows: 2 }
];

export function OperationScreen({ patientId, id, scan: openScan }: { patientId: string; id?: string; scan?: boolean }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const existing = id ? get('surgeries', id) : undefined;
  const hospitals = useMemo(() => [...new Set([...all('surgeries').map((s) => s.hospital), ...all('opd_visits').map((v) => v.hospital)].filter(Boolean))] as string[], []);
  const lastHospital = all('surgeries').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.hospital;
  const [s, setS] = useState<Partial<Surgery>>(existing || { date: today(), hospital: lastHospital, role: 'Primary surgeon', urgency: 'Elective', diagnosis_id: primaryDiagnosis(patientId)?.id });
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanNote, setScanNote] = useState('');
  const [hprRem, setHprRem] = useState(true);
  const [drainRem, setDrainRem] = useState(true);
  const [postop, setPostop] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!p) return <Empty>Patient not found.</Empty>;
  const dxList = all('diagnoses').filter((d) => d.patient_id === patientId);
  const mr = new Set(s.machine_read || []);
  const set = (k: K, val: unknown) => setS((x) => ({ ...x, [k]: val === '' ? undefined : val, machine_read: (x.machine_read || []).filter((m) => m !== k) }));
  const hasDrains = !!s.drains && !/^(nil|none|no|-)\b/i.test(s.drains.trim());

  const onScan = (r: ScanResult) => {
    setScan(r);
    const g = parseOperative(r.text);
    const next: Partial<Surgery> = { ...s };
    const filled: string[] = [];
    for (const [k, val] of Object.entries(g)) {
      const key = k as K;
      if (val && (!next[key] || (key === 'date' && !existing))) {
        (next as Record<string, unknown>)[key] = val;
        filled.push(key);
      }
    }
    next.machine_read = [...new Set([...(s.machine_read || []), ...filled])];
    setS(next);
    setScanNote(
      !r.text.trim()
        ? 'No text could be read from this photo. Type or dictate instead; the photo is still kept with the operation.'
        : filled.length === 1 && filled[0] === 'notes'
          ? 'The text was read, but no headings like Procedure, Findings or Drains were found, so it went into Notes.'
          : `${filled.length} box${filled.length === 1 ? '' : 'es'} filled from the photo. Check each marked box.`
    );
  };

  const save = async () => {
    setErr('');
    if (!s.procedure?.trim()) return setErr('Enter the procedure.');
    if (!s.date) return setErr('Enter the date of surgery.');
    setBusy(true);
    try {
      const rec: Surgery = {
        ...(s as Surgery),
        id: existing?.id || uid(),
        created_at: existing?.created_at || now(),
        updated_at: now(),
        patient_id: patientId,
        procedure: s.procedure.trim(),
        date: s.date,
        machine_read: s.machine_read?.length ? s.machine_read : undefined
      };
      if (scan && !rec.document_id) rec.document_id = await saveScan(patientId, 'Operative notes', rec.date, scan);
      await put('surgeries', rec);
      if (!existing) {
        if (hprRem) await addTask({ patient_id: patientId, type: 'HPR pending', due_date: addDays(rec.date, 7) });
        if (drainRem && hasDrains) await addTask({ patient_id: patientId, type: 'Drain removal', due_date: addDays(rec.date, 5) });
        if (postop && p.status !== 'Postoperative') await put('patients', { ...p, status: 'Postoperative' });
      }
      nav.toast(existing ? 'Operation updated' : 'Operation saved');
      nav.replace({ name: 'patient', id: patientId });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header title={existing ? 'Edit operation' : 'Operation'} sub={existing ? fmtDate(existing.date) : 'Operative logbook'} />
      <div className="banner-patient">
        <strong>{p.name}</strong> <span className="small">{ageSex(p)} · {p.code}</span>
      </div>
      {!existing && <ScanCard patient={p} kind="Operative notes" title="Operation notes" autoOpen={openScan} onResult={onScan} />}
      {scanNote && <p className="note">{scanNote}</p>}
      {existing?.document_id && (
        <button className="btn block" onClick={() => nav.go({ name: 'report', id: existing.document_id! })}>
          📄 View the photographed notes
        </button>
      )}

      <div className="card">
        <div className="two">
          <MR on={mr.has('date')}>
            <Field label="Date of surgery">
              <input type="date" value={s.date || ''} max={addDays(today(), 1)} onChange={(e) => set('date', e.target.value)} />
            </Field>
          </MR>
          <Field label="Hospital">
            <input list="op-hospitals" value={s.hospital || ''} onChange={(e) => set('hospital', e.target.value)} />
            <datalist id="op-hospitals">
              {hospitals.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
          </Field>
        </div>
        <MR on={mr.has('procedure')}>
          <Field label="Procedure *">
            <input list="procedures" value={s.procedure || ''} onChange={(e) => set('procedure', e.target.value)} placeholder="Type or pick" />
            <datalist id="procedures">
              {PROCEDURES.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </Field>
        </MR>
        {dxList.length > 0 && (
          <Field label="For diagnosis">
            <select value={s.diagnosis_id || ''} onChange={(e) => set('diagnosis_id', e.target.value)}>
              <option value="">—</option>
              {dxList.map((d) => (
                <option key={d.id} value={d.id}>
                  {diagnosisText(d)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Your role" group>
          <Chips options={ROLES} value={s.role} onChange={(v) => set('role', v)} />
        </Field>
        <Field label="Urgency" group>
          <Chips options={['Elective', 'Emergency'] as const} value={s.urgency} onChange={(v) => set('urgency', v)} />
        </Field>
        <p className="hint">🎤 To dictate, tap the microphone on your keyboard inside any box.</p>
        {TEXT_FIELDS.map((f) => (
          <MR key={f.k} on={mr.has(f.k)}>
            <Field label={f.label}>
              <textarea rows={mr.has(f.k) ? Math.max(f.rows, 3) : f.rows} value={(s[f.k] as string) || ''} placeholder={f.ph} onChange={(e) => set(f.k, e.target.value)} />
            </Field>
          </MR>
        ))}
        <div className="two">
          <MR on={mr.has('blood_loss_ml')}>
            <Field label="Blood loss (ml)">
              <input inputMode="numeric" value={s.blood_loss_ml || ''} onChange={(e) => set('blood_loss_ml', e.target.value.replace(/\D/g, ''))} />
            </Field>
          </MR>
          <MR on={mr.has('duration_min')}>
            <Field label="Duration (minutes)">
              <input inputMode="numeric" value={s.duration_min || ''} onChange={(e) => set('duration_min', e.target.value.replace(/\D/g, ''))} />
            </Field>
          </MR>
        </div>
      </div>

      {!existing ? (
        <div className="card">
          <strong>After saving</strong>
          <label className="check">
            <input type="checkbox" checked={hprRem} onChange={(e) => setHprRem(e.target.checked)} />
            <span>HPR pending reminder on {fmtDate(addDays(s.date || today(), 7))}</span>
          </label>
          {hasDrains && (
            <label className="check">
              <input type="checkbox" checked={drainRem} onChange={(e) => setDrainRem(e.target.checked)} />
              <span>Drain removal reminder on {fmtDate(addDays(s.date || today(), 5))}</span>
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={postop} onChange={(e) => setPostop(e.target.checked)} />
            <span>Set patient status to Postoperative</span>
          </label>
        </div>
      ) : (
        <>
          <label className="check card">
            <input type="checkbox" checked={!!s.verified} onChange={(e) => setS((x) => ({ ...x, verified: e.target.checked, machine_read: e.target.checked ? [] : x.machine_read }))} />
            <span>I have checked these details</span>
          </label>
          <button
            className="btn danger block"
            onClick={async () => {
              if (!confirm('Remove this operation? It can be restored from the audit log.')) return;
              await softDelete('surgeries', existing.id);
              nav.back();
            }}
          >
            Remove operation
          </button>
        </>
      )}
      {err && <p className="err">{err}</p>}
      <div className="sticky-save">
        <button className="btn primary block big" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : existing ? 'Save changes' : 'Save operation'}
        </button>
      </div>
    </div>
  );
}

export function Logbook() {
  useStore();
  const nav = useNav();
  const [q, setQ] = useState('');
  const t = today();
  const ops = all('surgeries').sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const query = q.toLowerCase().trim();
  const shown = ops.filter((o) => {
    if (!query) return true;
    const p = get('patients', o.patient_id);
    return [o.procedure, o.hospital, o.indication, o.role, o.neck_dissection, o.reconstruction, p?.name, p?.code].join(' ').toLowerCase().includes(query);
  });
  const year = ops.filter((o) => o.date.slice(0, 4) === t.slice(0, 4)).length;
  const month = ops.filter((o) => o.date.slice(0, 7) === t.slice(0, 7)).length;
  return (
    <div className="screen">
      <Header title="Operation log" sub={`${month} this month · ${year} this year · ${ops.length} in total`} />
      <div className="searchbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search procedure, patient, hospital…" />
      </div>
      <p className="hint">To add an operation, open the patient and tap 🔪 Operation.</p>
      {shown.length === 0 ? (
        <Empty>{ops.length ? 'No match.' : 'No operations recorded yet.'}</Empty>
      ) : (
        <div className="list">
          {shown.map((o) => {
            const p = get('patients', o.patient_id);
            return (
              <button key={o.id} className="row" onClick={() => nav.go({ name: 'operation', patientId: o.patient_id, id: o.id })}>
                <div className="row-main">
                  <div className="row-title">{o.procedure}</div>
                  <div className="row-sub">
                    {p?.name} {p ? ageSex(p) : ''} · {[o.hospital, o.role].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="due">
                  {fmtDate(o.date)}
                  {o.machine_read?.length ? <div className="due-rel">verify</div> : null}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
