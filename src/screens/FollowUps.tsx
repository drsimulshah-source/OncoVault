import { useState } from 'react';
import { all, get } from '../db';
import { FOLLOWUP_CHIPS } from '../data';
import { FollowUp } from '../types';
import { Empty, Header, phoneLink, useNav, useStore, whatsappLink } from '../ui';
import { addDays, ageSex, bucketOf, diagnosisText, dueTasks, fmtDate, fmtShort, patientVisits, primaryDiagnosis, relDays, setFollowUpStatus, today } from '../util';
import { ReminderList } from './Reminders';

const FILTERS = [
  { key: 'calls', label: 'Due + overdue' },
  { key: 'today', label: 'Today' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'lost', label: 'Lost' }
];

export function FollowUps({ filter = 'calls' }: { filter?: string }) {
  useStore();
  const nav = useNav();
  const [f, setF] = useState(filter);
  const reminders = f === 'reminders';
  const nDue = dueTasks().length;
  const seg = (
    <div className="seg">
      <button className={!reminders ? 'on' : ''} onClick={() => { setF('calls'); nav.replace({ name: 'followups', filter: 'calls' }); }}>
        Follow-ups
      </button>
      <button className={reminders ? 'on' : ''} onClick={() => { setF('reminders'); nav.replace({ name: 'followups', filter: 'reminders' }); }}>
        Reminders{nDue ? ` (${nDue})` : ''}
      </button>
    </div>
  );
  if (reminders)
    return (
      <div className="screen">
        <Header title="Reminders" back={false} />
        {seg}
        <ReminderList />
      </div>
    );
  const items = all('follow_ups')
    .filter((x) => {
      const open = ['Due', 'Contacted', 'Booked', 'Rescheduled'].includes(x.status);
      const b = bucketOf(x);
      if (f === 'lost') return x.status === 'Lost';
      if (!open) return false;
      if (f === 'calls') return b === 'today' || b === 'overdue';
      if (f === 'today') return b === 'today';
      if (f === 'overdue') return b === 'overdue';
      if (f === 'week') return b === 'today' || b === 'week';
      if (f === 'month') return b !== 'overdue' && b !== 'later';
      return true;
    })
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  return (
    <div className="screen">
      <Header title="Follow-ups" sub={`${items.length} patient${items.length === 1 ? '' : 's'}`} back={false} />
      {seg}
      <div className="filters">
        {FILTERS.map((x) => (
          <button key={x.key} className={'chip' + (f === x.key ? ' on' : '')} onClick={() => { setF(x.key); nav.replace({ name: 'followups', filter: x.key }); }}>
            {x.label}
          </button>
        ))}
      </div>
      {items.length === 0 ? <Empty>Nothing in this list.</Empty> : <div className="list">{items.map((x) => <FollowUpRow key={x.id} f={x} />)}</div>}
    </div>
  );
}

export function FollowUpRow({ f }: { f: FollowUp }) {
  const nav = useNav();
  const [open, setOpen] = useState(false);
  const [resched, setResched] = useState(false);
  const p = get('patients', f.patient_id);
  if (!p) return null;
  const last = patientVisits(p.id)[0];
  const b = bucketOf(f);
  const tone = b === 'overdue' ? 'red' : b === 'today' ? 'amber' : '';
  const attempts = (f.history || []).filter((h) => h.action.startsWith('Call:')).length;

  const act = async (status: FollowUp['status'], note?: string, extra?: Partial<FollowUp>) => {
    await setFollowUpStatus(f, status, extra, note);
    nav.toast(note || status);
    setOpen(false);
    setResched(false);
  };

  return (
    <div className={'fu ' + tone}>
      <button className="row" onClick={() => setOpen(!open)}>
        <div className="row-main">
          <div className="row-title">
            {p.name} <span className="muted">{ageSex(p)}</span>
          </div>
          <div className="row-sub">{diagnosisText(primaryDiagnosis(p.id)) || 'No diagnosis yet'}</div>
          <div className="row-sub">
            {f.reason} · last seen {last ? fmtShort(last.date) : '—'}
            {attempts > 0 && ` · ${attempts} call${attempts > 1 ? 's' : ''}`}
            {f.status !== 'Due' && ` · ${f.status}`}
          </div>
        </div>
        <div className={'due ' + tone}>
          <div>{fmtShort(f.due_date)}</div>
          <div className="due-rel">{relDays(f.due_date)}</div>
        </div>
      </button>
      {open && (
        <div className="fu-actions">
          <div className="fu-contact">
            <a className="btn" href={phoneLink(p.mobile)}>
              📞 Call
            </a>
            <a className="btn" href={whatsappLink(p.mobile)} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
            <button className="btn" onClick={() => nav.go({ name: 'patient', id: p.id })}>
              Open
            </button>
          </div>
          <div className="fu-outcomes">
            <button className="chip" onClick={() => act('Contacted', 'Call: reached, contacted')}>Contacted</button>
            <button className="chip" onClick={() => act(f.status, 'Call: no response')}>No response</button>
            <button className="chip" onClick={() => act(f.status, 'Call: busy')}>Busy</button>
            <button className="chip" onClick={() => act(f.status, 'Call: wrong number')}>Wrong number</button>
            <button className="chip" onClick={() => act('Contacted', 'Call: message sent')}>Message sent</button>
            <button className="chip" onClick={() => setResched(!resched)}>Booked / reschedule</button>
            <button className="chip" onClick={() => nav.go({ name: 'visit', patientId: p.id })}>Seen now → OPD</button>
            <button className="chip danger" onClick={() => act('Lost', 'Marked lost to follow-up')}>Lost to follow-up</button>
          </div>
          {resched && (
            <div className="fu-resched">
              {FOLLOWUP_CHIPS.slice(0, 4).map((c) => (
                <button key={c.label} className="chip" onClick={() => act('Booked', `Booked for ${fmtDate(addDays(today(), c.days))}`, { due_date: addDays(today(), c.days) })}>
                  {c.label}
                </button>
              ))}
              <input
                type="date"
                min={today()}
                onChange={(e) => e.target.value && act('Booked', `Booked for ${fmtDate(e.target.value)}`, { due_date: e.target.value })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
