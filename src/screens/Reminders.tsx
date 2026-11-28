import { useState } from 'react';
import { all, get } from '../db';
import { Task, TaskType } from '../types';
import { Empty, phoneLink, useNav, useStore } from '../ui';
import { addDays, addTask, ageSex, fmtDate, fmtShort, relDays, setTaskStatus, taskTitle, today } from '../util';

export const TASK_TYPES: TaskType[] = ['Call', 'HPR pending', 'Report pending', 'Surgery planning', 'Post-op review', 'Drain removal', 'Suture removal', 'MDT', 'Referral', 'Other'];

const DEFAULT_DAYS: Partial<Record<TaskType, number>> = { 'HPR pending': 7, 'Report pending': 3, 'Drain removal': 5, 'Suture removal': 10, 'Post-op review': 7, Call: 1 };

const WHEN = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: '3 days', days: 3 },
  { label: '1 wk', days: 7 },
  { label: '10 days', days: 10 },
  { label: '2 wk', days: 14 },
  { label: '1 mo', days: 30 }
];

/** Add a reminder. Keep the reason short and leave the diagnosis out, as on the plan. */
export function ReminderForm({ patientId, onDone, initialType }: { patientId?: string; onDone?: () => void; initialType?: TaskType }) {
  const nav = useNav();
  const [type, setType] = useState<TaskType>(initialType || 'HPR pending');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(addDays(today(), DEFAULT_DAYS[initialType || 'HPR pending'] ?? 1));

  const save = async (d = date) => {
    await addTask({ patient_id: patientId, type, due_date: d, reason: reason.trim() || undefined });
    nav.toast(`Reminder set for ${fmtDate(d)}`);
    setReason('');
    onDone?.();
  };

  return (
    <div className="card">
      <strong>New reminder</strong>
      <div className="chips">
        {TASK_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={'chip' + (type === t ? ' on' : '')}
            onClick={() => {
              setType(t);
              setDate(addDays(today(), DEFAULT_DAYS[t] ?? 1));
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field-label">Short note (optional)</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ask lab for IHC, discuss report" />
      </label>
      <div className="field" role="group" aria-label="When">
        <span className="field-label">When · {fmtDate(date)} ({relDays(date)})</span>
        <div className="chips">
          {WHEN.map((w) => (
            <button key={w.label} type="button" className={'chip' + (date === addDays(today(), w.days) ? ' on' : '')} onClick={() => setDate(addDays(today(), w.days))}>
              {w.label}
            </button>
          ))}
          <input type="date" value={date} min={today()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
      </div>
      <button className="btn primary block" onClick={() => save()}>
        Set reminder
      </button>
    </div>
  );
}

export function TaskRow({ t, showPatient = true }: { t: Task; showPatient?: boolean }) {
  const nav = useNav();
  const [open, setOpen] = useState(false);
  const p = t.patient_id ? get('patients', t.patient_id) : undefined;
  const n = t.due_date < today() ? 'red' : t.due_date === today() ? 'amber' : '';
  const done = t.status !== 'Open';

  const act = async (status: Task['status'], note: string, extra?: Partial<Task>) => {
    await setTaskStatus(t, status, note, extra);
    nav.toast(note);
    setOpen(false);
  };
  const snooze = (days: number) => {
    const d = addDays(today(), days);
    return act('Open', `Moved to ${fmtDate(d)}`, { due_date: d });
  };

  return (
    <div className={'fu ' + (done ? '' : n)}>
      <button className="row" onClick={() => setOpen(!open)}>
        <div className="row-main">
          <div className="row-title">
            {done && (t.status === 'Done' ? '✓ ' : '✕ ')}
            {taskTitle(t)}
          </div>
          {showPatient && (
            <div className="row-sub">
              {p ? (
                <>
                  {p.name} <span className="muted">{ageSex(p)} · {p.code}</span>
                </>
              ) : (
                'No patient'
              )}
            </div>
          )}
        </div>
        <div className={'due ' + (done ? '' : n)}>
          <div>{fmtShort(t.due_date)}</div>
          <div className="due-rel">{done ? t.status : relDays(t.due_date)}</div>
        </div>
      </button>
      {open && (
        <div className="fu-actions">
          {!done ? (
            <>
              <div className="fu-outcomes">
                <button className="chip on" onClick={() => act('Done', 'Done')}>
                  ✓ Done
                </button>
                <button className="chip" onClick={() => snooze(1)}>
                  Tomorrow
                </button>
                <button className="chip" onClick={() => snooze(3)}>
                  +3 days
                </button>
                <button className="chip" onClick={() => snooze(7)}>
                  +1 week
                </button>
                <input type="date" min={today()} className="chip-date" onChange={(e) => e.target.value && act('Open', `Moved to ${fmtDate(e.target.value)}`, { due_date: e.target.value })} />
                <button className="chip danger" onClick={() => act('Cancelled', 'Cancelled')}>
                  Not needed
                </button>
              </div>
            </>
          ) : (
            <div className="fu-outcomes">
              <button className="chip" onClick={() => act('Open', 'Reopened')}>
                Reopen
              </button>
            </div>
          )}
          {p && (
            <div className="fu-contact two-btn">
              <a className="btn" href={phoneLink(p.mobile)}>
                📞 Call
              </a>
              <button className="btn" onClick={() => nav.go({ name: 'patient', id: p.id })}>
                Open patient
              </button>
            </div>
          )}
          {(t.history || []).length > 0 && <div className="small muted">{(t.history || []).map((h) => `${fmtShort(h.at.slice(0, 10))}: ${h.action}`).join(' · ')}</div>}
        </div>
      )}
    </div>
  );
}

const FILTERS = [
  { key: 'due', label: 'Due + overdue' },
  { key: 'week', label: 'Next 7 days' },
  { key: 'all', label: 'All open' },
  { key: 'done', label: 'Done' }
];

export function ReminderList() {
  useStore();
  const [f, setF] = useState('due');
  const [adding, setAdding] = useState(false);
  const t = today();
  const items = all('tasks')
    .filter((x) => {
      if (f === 'done') return x.status !== 'Open';
      if (x.status !== 'Open') return false;
      if (f === 'due') return x.due_date <= t;
      if (f === 'week') return x.due_date <= addDays(t, 7);
      return true;
    })
    .sort((a, b) => (f === 'done' ? (b.done_at || b.updated_at).localeCompare(a.done_at || a.updated_at) : a.due_date.localeCompare(b.due_date)))
    .slice(0, 200);
  return (
    <>
      <div className="filters">
        {FILTERS.map((x) => (
          <button key={x.key} className={'chip' + (f === x.key ? ' on' : '')} onClick={() => setF(x.key)}>
            {x.label}
          </button>
        ))}
      </div>
      {adding ? (
        <ReminderForm onDone={() => setAdding(false)} />
      ) : (
        <button className="btn ghost block" onClick={() => setAdding(true)}>
          + Reminder without a patient
        </button>
      )}
      <p className="hint">To add a reminder for a patient, open the patient and tap ⏰ Reminder.</p>
      {items.length === 0 ? <Empty>Nothing in this list.</Empty> : <div className="list">{items.map((x) => <TaskRow key={x.id} t={x} />)}</div>}
    </>
  );
}
