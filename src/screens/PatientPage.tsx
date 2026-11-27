import { useState } from 'react';
import { all, get, now, put, uid } from '../db';
import { FOLLOWUP_CHIPS, STATUSES } from '../data';
import { PatientStatus } from '../types';
import { Empty, Header, phoneLink, statusClass, useNav, useStore, whatsappLink } from '../ui';
import { addDays, ageSex, diagnosisText, fmtDate, latestStaging, nextFollowUp, patientVisits, primaryDiagnosis, relDays, stageText, today } from '../util';

interface TItem {
  date: string;
  at: string;
  kind: string;
  title: string;
  body?: string;
  onClick?: () => void;
}

export function PatientPage({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const [fuOpen, setFuOpen] = useState(false);
  const [fuReason, setFuReason] = useState('Follow-up');
  const [expanded, setExpanded] = useState<string | null>(null);
  const p = get('patients', id);
  if (!p) return <Empty>Patient not found.</Empty>;

  const dx = all('diagnoses').filter((d) => d.patient_id === id);
  const primary = primaryDiagnosis(id);
  const stage = primary ? latestStaging(primary.id) : undefined;
  const next = nextFollowUp(id);
  const visits = patientVisits(id);

  const items: TItem[] = [];
  for (const v of visits)
    items.push({
      date: v.date,
      at: v.created_at,
      kind: 'OPD',
      title: `${v.visit_type} visit${v.hospital ? ' · ' + v.hospital : ''}`,
      body: [
        v.chief_complaint && `C/o: ${v.chief_complaint}`,
        v.history && `History: ${v.history}`,
        v.examination && `Exam: ${v.examination}`,
        v.assessment && `Assessment: ${v.assessment}`,
        v.investigations_advised?.length && `Advised: ${v.investigations_advised.join(', ')}`,
        v.investigations_reviewed && `Reviewed: ${v.investigations_reviewed}`,
        v.plan && `Plan: ${v.plan}`,
        v.surgery_advised && `Surgery advised: ${v.surgery_advised}`,
        v.referral && `Referral: ${v.referral}`,
        v.notes && `Notes: ${v.notes}`
      ]
        .filter(Boolean)
        .join('\n'),
      onClick: () => nav.go({ name: 'visit', patientId: id, visitId: v.id })
    });
  for (const d of dx)
    items.push({
      date: d.date_of_diagnosis || d.created_at.slice(0, 10),
      at: d.created_at,
      kind: 'Diagnosis',
      title: diagnosisText(d),
      body: [d.grade && `Grade: ${d.grade}`, d.intent && `Intent: ${d.intent}`, d.biomarkers && `Biomarkers: ${d.biomarkers}`].filter(Boolean).join('\n'),
      onClick: () => nav.go({ name: 'diagnosis', patientId: id, diagnosisId: d.id })
    });
  for (const s of all('stagings').filter((s) => s.patient_id === id))
    items.push({ date: s.date, at: s.created_at, kind: 'Stage', title: `${s.kind} stage: ${stageText(s)}`, onClick: () => nav.go({ name: 'diagnosis', patientId: id, diagnosisId: s.diagnosis_id }) });
  for (const f of all('follow_ups').filter((f) => f.patient_id === id))
    items.push({ date: f.due_date, at: f.created_at, kind: 'Follow-up', title: `${f.reason} — ${f.status}`, body: (f.history || []).map((h) => `${fmtDate(h.at.slice(0, 10))}: ${h.action}`).join('\n') });
  items.sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));

  const setStatus = async (s: PatientStatus) => {
    await put('patients', { ...p, status: s });
    nav.toast(`Status: ${s}`);
  };

  const addFollowUp = async (date: string) => {
    await put('follow_ups', { id: uid(), created_at: now(), updated_at: now(), patient_id: id, due_date: date, reason: fuReason || 'Follow-up', status: 'Due', history: [{ at: now(), action: `Set for ${fmtDate(date)}` }] });
    setFuOpen(false);
    nav.toast(`Follow-up set for ${fmtDate(date)}`);
  };

  return (
    <div className="screen">
      <Header title={p.name} sub={`${ageSex(p)} · ${p.code}${p.uhid ? ' · UHID ' + p.uhid : ''}`} right={<button className="hdr-btn" onClick={() => nav.go({ name: 'edit-patient', id })}>Edit</button>} />

      <div className="pcard">
        <div className="pcard-dx">{primary ? diagnosisText(primary) : <span className="muted">No diagnosis recorded</span>}</div>
        {stage && <div className="pcard-stage">{stageText(stage)}</div>}
        <div className="pcard-row">
          <select className={'status ' + statusClass(p.status)} value={p.status} onChange={(e) => setStatus(e.target.value as PatientStatus)}>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <span className="muted small">{next ? `Next follow-up ${fmtDate(next.due_date)} (${relDays(next.due_date)})` : 'No follow-up set'}</span>
        </div>
        <div className="pcard-contact">
          <a className="btn" href={phoneLink(p.mobile)}>📞 {p.mobile}</a>
          {p.whatsapp !== false && (
            <a className="btn" href={whatsappLink(p.mobile)} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
          )}
        </div>
        {p.private_note && <div className="private">🔒 {p.private_note}</div>}
      </div>

      <div className="actions4">
        <button className="act primary" onClick={() => nav.go({ name: 'visit', patientId: id })}>
          <span>🩺</span>OPD visit
        </button>
        <button className="act" onClick={() => nav.go({ name: 'diagnosis', patientId: id, diagnosisId: primary?.id })}>
          <span>🧬</span>Diagnosis
        </button>
        <button className="act" onClick={() => setFuOpen(!fuOpen)}>
          <span>📅</span>Follow-up
        </button>
        <button className="act" disabled title="Coming in part 2">
          <span>📷</span>Photo
        </button>
      </div>

      {fuOpen && (
        <div className="card">
          <label className="field">
            <span className="field-label">Reason</span>
            <input value={fuReason} onChange={(e) => setFuReason(e.target.value)} />
          </label>
          <div className="chips">
            {FOLLOWUP_CHIPS.map((c) => (
              <button key={c.label} className="chip" onClick={() => addFollowUp(addDays(today(), c.days))}>
                {c.label}
              </button>
            ))}
            <input type="date" min={today()} onChange={(e) => e.target.value && addFollowUp(e.target.value)} />
          </div>
        </div>
      )}

      {dx.length > 1 && (
        <div className="card">
          <strong>Diagnoses</strong>
          {dx.map((d) => (
            <button key={d.id} className="row" onClick={() => nav.go({ name: 'diagnosis', patientId: id, diagnosisId: d.id })}>
              <div className="row-main">
                <div className="row-title">{diagnosisText(d)}</div>
                <div className="row-sub">{d.is_primary ? 'Primary' : 'Other'} · {stageText(latestStaging(d.id))}</div>
              </div>
            </button>
          ))}
          <button className="btn ghost block" onClick={() => nav.go({ name: 'diagnosis', patientId: id })}>
            + Add another diagnosis
          </button>
        </div>
      )}

      <h2 className="sec">Timeline</h2>
      {items.length === 0 ? (
        <Empty>Nothing recorded yet. Start with an OPD visit.</Empty>
      ) : (
        <ol className="timeline">
          {items.map((it, i) => {
            const key = `${it.kind}-${i}`;
            const isOpen = expanded === key;
            return (
              <li key={key} className={'tl tl-' + it.kind.toLowerCase().replace(/\W/g, '')}>
                <div className="tl-date">{fmtDate(it.date)}</div>
                <div className="tl-body">
                  <button className="tl-head" onClick={() => setExpanded(isOpen ? null : key)}>
                    <span className="tl-kind">{it.kind}</span> {it.title}
                  </button>
                  {isOpen && (
                    <>
                      {it.body && <pre className="tl-text">{it.body}</pre>}
                      {it.onClick && (
                        <button className="btn small" onClick={it.onClick}>
                          Open / edit
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="muted small center">Created {fmtDate(p.created_at.slice(0, 10))}</p>
    </div>
  );
}
