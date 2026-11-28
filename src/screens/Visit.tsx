import { useMemo, useState } from 'react';
import { all, get, now, put, settings, uid } from '../db';
import { FOLLOWUP_CHIPS, INVESTIGATIONS, STATUSES, TEMPLATES } from '../data';
import { OpdVisit, PatientStatus } from '../types';
import { Chips, Empty, Field, Header, useNav, useStore } from '../ui';
import { parseOpd } from '../notesParse';
import { MR, saveScan, ScanCard, ScanResult } from './Scan';
import { addDays, ageSex, diagnosisText, fmtDate, latestStaging, patientVisits, primaryDiagnosis, saveVisit, stageText, today } from '../util';

type TextKey = 'chief_complaint' | 'history' | 'examination' | 'assessment' | 'differential' | 'investigations_reviewed' | 'plan' | 'surgery_advised' | 'referral' | 'followup_advice' | 'notes';

const MAIN: { k: TextKey; label: string; rows: number }[] = [
  { k: 'chief_complaint', label: 'Chief complaint', rows: 1 },
  { k: 'history', label: 'History', rows: 3 },
  { k: 'examination', label: 'Examination', rows: 3 },
  { k: 'assessment', label: 'Clinical diagnosis / assessment', rows: 2 },
  { k: 'plan', label: 'Treatment plan', rows: 3 }
];
const EXTRA: { k: TextKey; label: string; rows: number }[] = [
  { k: 'differential', label: 'Differential diagnosis', rows: 1 },
  { k: 'investigations_reviewed', label: 'Investigations / HPR / imaging reviewed', rows: 3 },
  { k: 'surgery_advised', label: 'Surgery advised', rows: 1 },
  { k: 'referral', label: 'Referral', rows: 1 },
  { k: 'followup_advice', label: 'Follow-up advice', rows: 1 },
  { k: 'notes', label: 'Notes', rows: 2 }
];

export function VisitScreen({ patientId, visitId, scan: openScan }: { patientId: string; visitId?: string; scan?: boolean }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const existing = visitId ? get('opd_visits', visitId) : undefined;
  const isFirst = patientVisits(patientId).filter((v) => v.id !== visitId).length === 0;
  const lastHospital = all('opd_visits').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.hospital || settings().default_hospital || '';
  const hospitals = useMemo(() => [...new Set(all('opd_visits').map((v) => v.hospital).filter(Boolean))] as string[], []);
  const linkedFu = existing ? all('follow_ups').find((f) => f.source_visit_id === existing.id) : undefined;

  const [v, setV] = useState<Partial<OpdVisit>>(
    existing || { date: today(), hospital: lastHospital, visit_type: isFirst ? 'New' : 'Follow-up', investigations_advised: [] }
  );
  const [showExtra, setShowExtra] = useState(!!existing && EXTRA.some((e) => existing[e.k]));
  const [fuDate, setFuDate] = useState<string | undefined>(linkedFu?.due_date);
  const [fuReason, setFuReason] = useState(linkedFu?.reason || (isFirst ? 'Review with reports' : 'Follow-up'));
  const [otherInv, setOtherInv] = useState('');
  const [status, setStatus] = useState<PatientStatus | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanNote, setScanNote] = useState('');
  if (!p) return <Empty>Patient not found.</Empty>;

  const primary = primaryDiagnosis(patientId);
  const last = patientVisits(patientId).find((x) => x.id !== visitId);
  const set = (k: keyof OpdVisit, val: unknown) => setV((x) => ({ ...x, [k]: val, machine_read: (x.machine_read || []).filter((m) => m !== k) }));
  const mr = new Set(v.machine_read || []);

  const onScan = (r: ScanResult) => {
    setScan(r);
    const g = parseOpd(r.text);
    const filled: string[] = [];
    const next: Partial<OpdVisit> = { ...v };
    for (const [k, val] of Object.entries(g.fields)) {
      const key = k as TextKey;
      if (val && !v[key]) {
        next[key] = val;
        filled.push(key);
      }
    }
    const inv = g.investigations.filter((i) => !(v.investigations_advised || []).includes(i));
    if (inv.length) {
      next.investigations_advised = [...(v.investigations_advised || []), ...inv];
      filled.push('investigations_advised');
    }
    if (!filled.length && r.text.trim() && !v.notes) {
      next.notes = r.text.trim();
      filled.push('notes');
    }
    next.machine_read = [...new Set([...(v.machine_read || []), ...filled])];
    setV(next);
    if (g.otherInvestigations.length && !otherInv) setOtherInv(g.otherInvestigations.join(', '));
    if (g.followupDays && !fuDate) setFuDate(addDays(v.date || today(), g.followupDays));
    if (filled.some((k) => EXTRA.some((e) => e.k === k))) setShowExtra(true);
    const n = filled.length;
    setScanNote(
      !r.text.trim()
        ? 'No text could be read from this photo. Type or dictate instead; the photo is still kept with the visit.'
        : n === 1 && filled[0] === 'notes'
          ? 'The text was read, but no headings like C/o, O/E, Impression or Plan were found, so it went into Notes.'
          : `${n} box${n === 1 ? '' : 'es'} filled from the photo${g.followupDays ? ', and the follow-up date' : ''}. Check each marked box.`
    );
  };

  const applyTemplate = (name: string) => {
    const t = TEMPLATES.find((x) => x.name === name);
    if (!t) return;
    setV((x) => {
      const next: Partial<OpdVisit> = { ...x, template: t.name, visit_type: t.visit_type };
      for (const [k, val] of Object.entries(t.fields)) {
        const key = k as TextKey;
        if (!x[key]) next[key] = val;
      }
      return next;
    });
    if (t.reason) setFuReason(t.reason);
  };

  const save = async () => {
    setBusy(true);
    const inv = [...(v.investigations_advised || []), ...otherInv.split(',').map((s) => s.trim()).filter(Boolean)];
    const rec: OpdVisit = {
      ...(v as OpdVisit),
      id: existing?.id || uid(),
      created_at: existing?.created_at || now(),
      updated_at: now(),
      patient_id: patientId,
      date: v.date || today(),
      visit_type: v.visit_type || 'New',
      investigations_advised: inv,
      next_followup: fuDate,
      machine_read: v.machine_read?.length ? v.machine_read : undefined
    };
    if (scan && !rec.document_id) rec.document_id = await saveScan(patientId, 'OPD notes', rec.date, scan);
    await saveVisit(rec, fuDate ? { date: fuDate, reason: fuReason || 'Follow-up' } : undefined);
    const newStatus = status || (p.status === 'New OPD' && inv.length ? 'Workup ongoing' : undefined);
    if (newStatus && newStatus !== p.status) await put('patients', { ...p, status: newStatus });
    nav.toast(fuDate ? `Saved. Follow-up ${fmtDate(fuDate)}` : 'Visit saved');
    nav.replace({ name: 'patient', id: patientId });
  };

  return (
    <div className="screen visit">
      <Header title={existing ? 'Edit OPD visit' : 'OPD visit'} sub={existing ? fmtDate(existing.date) : undefined} />
      <div className="banner-patient">
        <div>
          <strong>{p.name}</strong> {ageSex(p)} · {p.code}
        </div>
        <div className="small">
          {primary ? `${diagnosisText(primary)} ${stageText(primary ? latestStaging(primary.id) : undefined)}` : 'No diagnosis yet'}
          {last && ` · last seen ${fmtDate(last.date)}`}
        </div>
      </div>

      {!existing && <ScanCard patient={p} kind="OPD notes" title="OPD sheet" autoOpen={openScan} onResult={onScan} />}
      {scanNote && <p className="note">{scanNote}</p>}

      {last?.plan && !existing && (
        <details className="lastplan">
          <summary>Last visit plan ({fmtDate(last.date)})</summary>
          <p>{last.plan}</p>
        </details>
      )}

      <div className="card">
        <div className="two">
          <Field label="Date">
            <input type="date" value={v.date} max={today()} onChange={(e) => set('date', e.target.value)} />
          </Field>
          <Field label="Hospital / location">
            <input list="hospitals" value={v.hospital || ''} onChange={(e) => set('hospital', e.target.value)} />
            <datalist id="hospitals">
              {hospitals.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Visit type" group>
          <Chips options={['New', 'Follow-up', 'Post-op', 'Review'] as const} value={v.visit_type} onChange={(x) => set('visit_type', x)} />
        </Field>
        <Field label="Template (fills empty boxes only)" group>
          <div className="chips">
            {TEMPLATES.map((t) => (
              <button key={t.name} type="button" className={'chip' + (v.template === t.name ? ' on' : '')} onClick={() => applyTemplate(t.name)}>
                {t.name}
              </button>
            ))}
          </div>
        </Field>
        <p className="hint">🎤 To dictate, tap the microphone on your keyboard inside any box.</p>

        {MAIN.map((f) => (
          <MR key={f.k} on={mr.has(f.k)}>
            <Field label={f.label}>
              <textarea rows={mr.has(f.k) ? Math.max(f.rows, 3) : f.rows} value={(v[f.k] as string) || ''} onChange={(e) => set(f.k, e.target.value)} />
            </Field>
          </MR>
        ))}

        <MR on={mr.has('investigations_advised')}>
          <Field label="Investigations advised" group>
            <Chips options={INVESTIGATIONS} value={v.investigations_advised} onChange={(x) => set('investigations_advised', x)} multi />
            <input placeholder="Other (comma separated)" value={otherInv} onChange={(e) => setOtherInv(e.target.value)} />
          </Field>
        </MR>

        {!showExtra ? (
          <button className="btn ghost block" onClick={() => setShowExtra(true)}>
            + Reports reviewed, surgery advised, referral, notes
          </button>
        ) : (
          EXTRA.map((f) => (
            <MR key={f.k} on={mr.has(f.k)}>
              <Field label={f.label}>
                <textarea rows={mr.has(f.k) ? Math.max(f.rows, 3) : f.rows} value={(v[f.k] as string) || ''} onChange={(e) => set(f.k, e.target.value)} />
              </Field>
            </MR>
          ))
        )}

        <Field label={`Patient status (now: ${p.status})`}>
          <select value={status || ''} onChange={(e) => setStatus((e.target.value || undefined) as PatientStatus | undefined)}>
            <option value="">Keep as is</option>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="card fu-card">
        <strong>Next follow-up</strong>
        <div className="chips">
          {FOLLOWUP_CHIPS.map((c) => {
            const d = addDays(v.date || today(), c.days);
            return (
              <button key={c.label} type="button" className={'chip' + (fuDate === d ? ' on' : '')} onClick={() => setFuDate(fuDate === d ? undefined : d)}>
                {c.label}
              </button>
            );
          })}
          <input type="date" value={fuDate || ''} min={today()} onChange={(e) => setFuDate(e.target.value || undefined)} />
        </div>
        {fuDate && (
          <Field label={`Reason (due ${fmtDate(fuDate)})`}>
            <input value={fuReason} onChange={(e) => setFuReason(e.target.value)} />
          </Field>
        )}
      </div>

      <div className="sticky-save">
        <button className="btn primary block big" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : fuDate ? `Save · follow-up ${fmtDate(fuDate)}` : 'Save visit'}
        </button>
      </div>
    </div>
  );
}
