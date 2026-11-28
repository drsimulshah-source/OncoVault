import { all, get, now, put, settings, uid, updateSettings } from './db';
import { Diagnosis, FollowUp, OpdVisit, Patient, Staging, Task, TaskType } from './types';

// ---------- Dates (local calendar dates as YYYY-MM-DD) ----------
export function today(): string {
  return localDate(new Date());
}
export function localDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days));
}
export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(date?: string): string {
  if (!date) return '';
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
export function fmtShort(date?: string): string {
  if (!date) return '';
  const [, m, d] = date.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
export function relDays(date: string): string {
  const n = daysBetween(today(), date);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

// ---------- Patients ----------
export function patientAge(p: Patient): number | undefined {
  if (p.dob) {
    const [y, m, d] = p.dob.split('-').map(Number);
    const t = new Date();
    let a = t.getFullYear() - y;
    if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) a--;
    return a;
  }
  if (p.age != null && p.age_recorded_on) return p.age + Math.floor(daysBetween(p.age_recorded_on, today()) / 365.25);
  return p.age;
}
export const ageSex = (p: Patient) => `${patientAge(p) ?? '?'}${p.sex}`;

export const digits = (s?: string) => (s || '').replace(/\D/g, '').slice(-10);
const norm = (s?: string) => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export async function nextPatientCode(): Promise<string> {
  const s = settings();
  const seq = (s.patient_seq || 0) + 1;
  await updateSettings({ patient_seq: seq });
  return `SO-${today().slice(2, 4)}-${String(seq).padStart(4, '0')}`;
}

export interface DupMatch {
  patient: Patient;
  why: string;
}

export function findDuplicates(input: { name?: string; mobile?: string; age?: number; uhid?: string }): DupMatch[] {
  const out: DupMatch[] = [];
  const mob = digits(input.mobile);
  const name = norm(input.name);
  for (const p of all('patients')) {
    if (mob.length >= 10 && (digits(p.mobile) === mob || digits(p.alt_mobile) === mob)) {
      out.push({ patient: p, why: 'Same mobile number' });
      continue;
    }
    if (input.uhid && p.uhid && norm(p.uhid) === norm(input.uhid)) {
      out.push({ patient: p, why: 'Same UHID' });
      continue;
    }
    if (name.length >= 3) {
      const pn = norm(p.name);
      const firstMatch = pn.split(' ')[0] === name.split(' ')[0];
      const close = pn === name || (firstMatch && (pn.includes(name) || name.includes(pn)));
      const age = patientAge(p);
      const ageOk = input.age == null || age == null || Math.abs(age - input.age) <= 2;
      if (close && ageOk) out.push({ patient: p, why: input.age != null ? 'Similar name and age' : 'Similar name' });
    }
  }
  return out.slice(0, 5);
}

// ---------- Clinical helpers ----------
export function primaryDiagnosis(patientId: string): Diagnosis | undefined {
  const ds = all('diagnoses').filter((d) => d.patient_id === patientId);
  return ds.find((d) => d.is_primary) || ds[0];
}
export function latestStaging(diagnosisId: string): Staging | undefined {
  const ss = all('stagings').filter((s) => s.diagnosis_id === diagnosisId);
  const order = { Pathological: 3, 'Post-neoadjuvant': 2, Recurrence: 4, Clinical: 1 } as const;
  return ss.sort((a, b) => b.date.localeCompare(a.date) || order[b.kind] - order[a.kind])[0];
}
export function stageText(s?: Staging): string {
  if (!s) return '';
  const prefix = s.kind === 'Pathological' ? 'p' : s.kind === 'Post-neoadjuvant' ? 'yp' : s.kind === 'Recurrence' ? 'r' : 'c';
  const tnm = [s.t && `${prefix}T${s.t}`, s.n && `N${s.n}`, s.m && `M${s.m}`].filter(Boolean).join(' ');
  return [tnm, s.stage_group && `Stage ${s.stage_group}`].filter(Boolean).join(' · ');
}
export function diagnosisText(d?: Diagnosis): string {
  if (!d) return '';
  const site = d.subsite || d.site || d.system;
  const side = d.laterality && d.laterality !== 'NA' && d.laterality !== 'Midline' ? `${d.laterality.toLowerCase()} ` : '';
  const hist = d.histology ? `${d.histology}, ` : '';
  return `${hist}${side}${side ? site.toLowerCase() : site}`;
}
export function patientVisits(patientId: string): OpdVisit[] {
  return all('opd_visits')
    .filter((v) => v.patient_id === patientId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
}
export function openFollowUps(patientId?: string): FollowUp[] {
  return all('follow_ups').filter((f) => (!patientId || f.patient_id === patientId) && ['Due', 'Contacted', 'Booked', 'Rescheduled'].includes(f.status));
}
export function nextFollowUp(patientId: string): FollowUp | undefined {
  return openFollowUps(patientId).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
}

export async function saveVisit(visit: OpdVisit, followUp?: { date: string; reason: string }) {
  const saved = await put('opd_visits', visit);
  // Seeing the patient closes any follow-up that was due up to two weeks after this visit.
  for (const f of openFollowUps(visit.patient_id)) {
    if (f.source_visit_id === visit.id) continue;
    if (f.due_date <= addDays(visit.date, 14)) {
      await put('follow_ups', {
        ...f,
        status: 'Done',
        completed_visit_id: visit.id,
        history: [...(f.history || []), { at: now(), action: `Completed by visit on ${fmtDate(visit.date)}` }]
      });
    }
  }
  if (followUp) {
    const existing = all('follow_ups').find((f) => f.source_visit_id === visit.id && f.status !== 'Done');
    await put('follow_ups', {
      id: existing?.id || uid(),
      created_at: existing?.created_at || now(),
      updated_at: now(),
      patient_id: visit.patient_id,
      due_date: followUp.date,
      reason: followUp.reason,
      source_visit_id: visit.id,
      status: existing?.status || 'Due',
      history: [...(existing?.history || []), { at: now(), action: `Set for ${fmtDate(followUp.date)}` }]
    });
  }
  return saved;
}

export async function setFollowUpStatus(f: FollowUp, status: FollowUp['status'], extra?: Partial<FollowUp>, note?: string) {
  await put('follow_ups', {
    ...f,
    ...extra,
    status,
    history: [...(f.history || []), { at: now(), action: note || status }]
  });
  if (status === 'Lost') {
    const p = get('patients', f.patient_id);
    if (p) await put('patients', { ...p, status: 'Lost to follow-up' });
  }
}

export type Bucket = 'overdue' | 'today' | 'week' | 'month' | 'later';
export function bucketOf(f: FollowUp): Bucket {
  const n = daysBetween(today(), f.due_date);
  if (n < 0) return 'overdue';
  if (n === 0) return 'today';
  if (n <= 7) return 'week';
  if (n <= 31) return 'month';
  return 'later';
}

// ---------- Search ----------
export interface SearchHit {
  kind: 'Patient' | 'Visit' | 'HPR' | 'Report' | 'Operation';
  opId?: string;
  patient: Patient;
  label: string;
  sub: string;
  visitId?: string;
  docId?: string;
}

export function search(q: string): SearchHit[] {
  const query = norm(q);
  if (!query) return [];
  const qd = q.replace(/\D/g, '');
  const terms = query.split(' ');
  const hits: SearchHit[] = [];
  const patients = all('patients');
  const pmap = new Map(patients.map((p) => [p.id, p]));
  for (const p of patients) {
    const d = primaryDiagnosis(p.id);
    const hay = norm([p.name, p.code, p.uhid, p.city, p.status, p.referring_doctor, d?.system, d?.site, d?.subsite, d?.histology, d && stageText(latestStaging(d.id))].join(' '));
    const mobileHit = qd.length >= 4 && (digits(p.mobile).includes(qd) || digits(p.alt_mobile).includes(qd));
    if (mobileHit || terms.every((t) => hay.includes(t))) {
      hits.push({ kind: 'Patient', patient: p, label: p.name, sub: [p.code, ageSex(p), diagnosisText(d)].filter(Boolean).join(' · ') });
    }
  }
  for (const v of all('opd_visits')) {
    const p = pmap.get(v.patient_id);
    if (!p) continue;
    const hay = norm([v.chief_complaint, v.history, v.examination, v.assessment, v.plan, v.surgery_advised, v.hospital, fmtDate(v.date), (v.investigations_advised || []).join(' ')].join(' '));
    if (terms.every((t) => hay.includes(t))) {
      hits.push({ kind: 'Visit', patient: p, visitId: v.id, label: `${p.name} — visit ${fmtDate(v.date)}`, sub: v.assessment || v.plan || v.chief_complaint || '' });
    }
  }
  for (const h of all('hpr_reports')) {
    const p = pmap.get(h.patient_id);
    if (!p) continue;
    const hay = norm(['hpr', h.histology, h.specimen, h.specimen_type, h.report_no, h.lab, h.pt && `pt${h.pt}`, h.pn && `pn${h.pn}`, h.comments, h.biomarkers, h.molecular].join(' '));
    if (terms.every((t) => hay.includes(t))) hits.push({ kind: 'HPR', patient: p, label: `${p.name} — HPR ${fmtDate(h.date)}`, sub: h.histology || h.specimen || '' });
  }
  for (const o of all('surgeries')) {
    const p = pmap.get(o.patient_id);
    if (!p) continue;
    const hay = norm(['operation surgery', o.procedure, o.hospital, o.indication, o.neck_dissection, o.reconstruction, o.findings, o.specimen, fmtDate(o.date)].join(' '));
    if (terms.every((t) => hay.includes(t))) hits.push({ kind: 'Operation', patient: p, opId: o.id, label: `${p.name} — ${o.procedure}`, sub: fmtDate(o.date) });
  }
  for (const d of all('documents')) {
    const p = pmap.get(d.patient_id);
    if (!p) continue;
    const hay = norm([d.kind, d.lab, d.notes, d.text].join(' '));
    if (terms.every((t) => hay.includes(t))) hits.push({ kind: 'Report', patient: p, docId: d.id, label: `${p.name} — ${d.kind} ${fmtDate(d.date)}`, sub: d.lab || '' });
  }
  return hits.slice(0, 60);
}

// ---------- Reminders (tasks) ----------
export function openTasks(patientId?: string): Task[] {
  return all('tasks')
    .filter((t) => t.status === 'Open' && (!patientId || t.patient_id === patientId))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.created_at.localeCompare(b.created_at));
}
export function dueTasks(): Task[] {
  const t = today();
  return openTasks().filter((x) => x.due_date <= t);
}
export async function addTask(input: { patient_id?: string; type: TaskType; due_date: string; reason?: string }) {
  return put('tasks', { id: uid(), created_at: now(), updated_at: now(), status: 'Open', ...input, history: [{ at: now(), action: `Set for ${fmtDate(input.due_date)}` }] });
}
export async function setTaskStatus(task: Task, status: Task['status'], note?: string, extra?: Partial<Task>) {
  return put('tasks', {
    ...task,
    ...extra,
    status,
    done_at: status === 'Done' ? now() : task.done_at,
    history: [...(task.history || []), { at: now(), action: note || status }]
  });
}
/** Closes open reminders of these types for a patient, e.g. "HPR pending" when the HPR is entered. */
export async function closeTasks(patientId: string, types: TaskType[], note: string) {
  let n = 0;
  for (const t of openTasks(patientId)) {
    if (types.includes(t.type)) {
      await setTaskStatus(t, 'Done', note);
      n++;
    }
  }
  return n;
}
export function taskTitle(t: Task) {
  return t.reason ? `${t.type}: ${t.reason}` : t.type;
}
