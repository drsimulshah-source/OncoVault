import { useState } from 'react';
import { all, get, now, put, uid } from '../db';
import { FOLLOWUP_CHIPS, STATUSES } from '../data';
import { PatientStatus } from '../types';
import { Empty, Header, phoneLink, statusClass, useNav, useStore, whatsappLink } from '../ui';
import { addDays, ageSex, diagnosisText, fmtDate, latestStaging, nextFollowUp, openTasks, patientVisits, primaryDiagnosis, relDays, stageText, taskTitle, today } from '../util';
import { PhotoGallery } from './Photos';
import { ReportsList } from './Reports';
import { hprSummary } from './Hpr';
import { ReminderForm, TaskRow } from './Reminders';
import { SecureImg } from '../media';

interface TItem {
  date: string;
  at: string;
  kind: string;
  title: string;
  body?: string;
  onClick?: () => void;
  thumb?: string;
}

export function PatientPage({ id, tab: initialTab }: { id: string; tab?: 'timeline' | 'photos' | 'reports' }) {
  useStore();
  const nav = useNav();
  const [tab, setTab] = useState(initialTab || 'timeline');
  const [remOpen, setRemOpen] = useState(false);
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
  const photos = all('photos').filter((x) => x.patient_id === id);
  const docs = all('documents').filter((x) => x.patient_id === id);
  const hprs = all('hpr_reports').filter((x) => x.patient_id === id);
  const tasks = all('tasks').filter((x) => x.patient_id === id);
  const pending = openTasks(id);
  // Photos taken on the same day at the same site show as one timeline entry.
  const photoDays = new Map<string, typeof photos>();
  for (const ph of photos) {
    const k = `${ph.taken_on}|${ph.site || ''}|${ph.phase || ''}`;
    photoDays.set(k, [...(photoDays.get(k) || []), ph]);
  }
  for (const list of photoDays.values()) {
    const ph = list[0];
    items.push({
      date: ph.taken_on,
      at: ph.created_at,
      kind: 'Photo',
      title: `${list.length > 1 ? list.length + ' photos' : 'Photo'}${ph.site ? ' · ' + ph.site : ''}${ph.phase ? ' · ' + ph.phase : ''}`,
      body: list.map((x) => x.description).filter(Boolean).join('\n'),
      thumb: ph.thumb_id,
      onClick: () => nav.go({ name: 'photo', id: ph.id })
    });
  }
  for (const d of docs)
    items.push({
      date: d.date,
      at: d.created_at,
      kind: 'Report',
      title: `${d.kind}${d.lab ? ' · ' + d.lab : ''}`,
      body: d.text ? d.text.slice(0, 400) + (d.text.length > 400 ? '…' : '') : d.notes,
      thumb: d.pages[0]?.thumb_id,
      onClick: () => nav.go({ name: 'report', id: d.id })
    });
  for (const hr of hprs)
    items.push({
      date: hr.date,
      at: hr.created_at,
      kind: 'HPR',
      title: hprSummary(hr) + (hr.verified ? '' : ' (verify)'),
      body: [hr.specimen_type && `Specimen: ${hr.specimen_type}${hr.specimen ? ' — ' + hr.specimen : ''}`, hr.grade && `Grade: ${hr.grade}`, hr.tumour_size && `Size: ${hr.tumour_size}`, hr.doi_mm && `DOI: ${hr.doi_mm} mm`, hr.lvi && `LVI: ${hr.lvi}`, hr.pni && `PNI: ${hr.pni}`, hr.closest_margin_mm && `Closest margin: ${hr.closest_margin_mm} mm`, hr.ene && `ENE: ${hr.ene}`, hr.comments]
        .filter(Boolean)
        .join('\n'),
      onClick: () => nav.go({ name: 'hpr', patientId: id, hprId: hr.id })
    });
  for (const op of all('surgeries').filter((x) => x.patient_id === id))
    items.push({
      date: op.date,
      at: op.created_at,
      kind: 'Surgery',
      title: `${op.procedure}${op.hospital ? ' · ' + op.hospital : ''}${op.machine_read?.length ? ' (verify)' : ''}`,
      body: [op.role && `Role: ${op.role}`, op.neck_dissection && `Neck: ${op.neck_dissection}`, op.reconstruction && `Reconstruction: ${op.reconstruction}`, op.findings && `Findings: ${op.findings}`, op.blood_loss_ml && `Blood loss: ${op.blood_loss_ml} ml`, op.duration_min && `Duration: ${op.duration_min} min`, op.drains && `Drains: ${op.drains}`, op.complications && `Complications: ${op.complications}`]
        .filter(Boolean)
        .join('\n'),
      onClick: () => nav.go({ name: 'operation', patientId: id, id: op.id })
    });
  for (const tk of tasks)
    items.push({ date: tk.status === 'Done' && tk.done_at ? tk.done_at.slice(0, 10) : tk.due_date, at: tk.created_at, kind: 'Reminder', title: `${taskTitle(tk)} — ${tk.status}`, body: (tk.history || []).map((h) => `${fmtDate(h.at.slice(0, 10))}: ${h.action}`).join('\n') });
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

      <div className="actions8">
        <button className="act primary" onClick={() => nav.go({ name: 'visit', patientId: id })}>
          <span>🩺</span>OPD visit
        </button>
        <button className="act" onClick={() => nav.go({ name: 'visit', patientId: id, scan: true })}>
          <span>📷</span>OPD from photo
        </button>
        <button className="act" onClick={() => nav.go({ name: 'diagnosis', patientId: id, diagnosisId: primary?.id })}>
          <span>🧬</span>Diagnosis
        </button>
        <button className={'act' + (fuOpen ? ' on' : '')} onClick={() => { setFuOpen(!fuOpen); setRemOpen(false); }}>
          <span>📅</span>Follow-up
        </button>
        <button className="act" onClick={() => nav.go({ name: 'photo-new', patientId: id })}>
          <span>🖼️</span>Clinical photo
        </button>
        <button className="act" onClick={() => nav.go({ name: 'report-new', patientId: id })}>
          <span>📄</span>Report / HPR
        </button>
        <button className="act" onClick={() => nav.go({ name: 'operation', patientId: id })}>
          <span>🔪</span>Operation
        </button>
        <button className={'act' + (remOpen ? ' on' : '')} onClick={() => { setRemOpen(!remOpen); setFuOpen(false); }}>
          <span>⏰</span>Reminder
        </button>
      </div>

      {remOpen && <ReminderForm patientId={id} onDone={() => setRemOpen(false)} />}
      {pending.length > 0 && (
        <div className="list pending">
          {pending.map((tk) => (
            <TaskRow key={tk.id} t={tk} showPatient={false} />
          ))}
        </div>
      )}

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

      <div className="seg">
        <button className={tab === 'timeline' ? 'on' : ''} onClick={() => setTab('timeline')}>
          Timeline
        </button>
        <button className={tab === 'photos' ? 'on' : ''} onClick={() => setTab('photos')}>
          Photos{photos.length ? ` (${photos.length})` : ''}
        </button>
        <button className={tab === 'reports' ? 'on' : ''} onClick={() => setTab('reports')}>
          Reports{docs.length + hprs.length ? ` (${docs.length + hprs.length})` : ''}
        </button>
      </div>
      {tab === 'photos' ? (
        <PhotoGallery patientId={id} />
      ) : tab === 'reports' ? (
        <ReportsList patientId={id} />
      ) : items.length === 0 ? (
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
                    {it.thumb && <SecureImg id={it.thumb} className="tl-thumb" />}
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
