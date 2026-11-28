import { all, get, settings } from '../db';
import { Empty, useNav, useStore } from '../ui';
import { ageSex, bucketOf, daysBetween, diagnosisText, dueTasks, fmtDate, openFollowUps, primaryDiagnosis, today } from '../util';
import { FollowUpRow } from './FollowUps';
import { TaskRow } from './Reminders';

export function Today() {
  useStore();
  const nav = useNav();
  const s = settings();
  const t = today();
  const month = t.slice(0, 7);
  const visits = all('opd_visits');
  const todays = visits.filter((v) => v.date === t);
  const monthVisits = visits.filter((v) => v.date.startsWith(month));
  const open = openFollowUps();
  const dueToday = open.filter((f) => bucketOf(f) === 'today');
  const overdue = open.filter((f) => bucketOf(f) === 'overdue');
  const patients = all('patients');
  const newMonth = patients.filter((p) => p.created_at.slice(0, 7) === month).length;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const backupAge = s.last_backup_at ? daysBetween(s.last_backup_at.slice(0, 10), t) : null;
  const needsBackup = patients.length > 0 && (backupAge === null || backupAge >= (s.backup_reminder_days || 1));

  const callList = [...overdue, ...dueToday].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const reminders = dueTasks();
  const unverified = all('hpr_reports').filter((h) => !h.verified);
  const opsToCheck = all('surgeries').filter((o) => o.machine_read?.length);
  const recent = [...todays].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <div className="screen">
      <div className="today-hdr">
        <div className="today-date">{fmtDate(t)}</div>
        <h1>
          {greet}, {s.doctor_name}
        </h1>
      </div>

      {needsBackup && (
        <button className="banner warn" onClick={() => nav.go({ name: 'backup' })}>
          <strong>{backupAge === null ? 'No backup yet.' : `Last backup ${backupAge} day${backupAge === 1 ? '' : 's'} ago.`}</strong> Tap to back up to Google Drive now.
        </button>
      )}

      <div className="tiles">
        <Tile n={todays.length} label="OPD today" onClick={() => nav.go({ name: 'patients' })} />
        <Tile n={todays.filter((v) => v.visit_type === 'New').length} label="New today" />
        <Tile n={dueToday.length} label="Follow-ups due" tone="amber" onClick={() => nav.go({ name: 'followups', filter: 'today' })} />
        <Tile n={overdue.length} label="Overdue" tone={overdue.length ? 'red' : undefined} onClick={() => nav.go({ name: 'followups', filter: 'overdue' })} />
      </div>
      <div className="month-line">
        This month: <b>{monthVisits.length}</b> OPD visits · <b>{newMonth}</b> new patients · <b>{patients.length}</b> patients in total
      </div>

      <div className="quick">
        <button className="qa primary" onClick={() => nav.go({ name: 'patients' })}>
          <span className="qa-ico">🩺</span>New OPD
        </button>
        <button className="qa" onClick={() => nav.go({ name: 'new-patient' })}>
          <span className="qa-ico">➕</span>New patient
        </button>
        <button className="qa" onClick={() => nav.go({ name: 'followups', filter: 'today' })}>
          <span className="qa-ico">📅</span>Follow-ups
        </button>
        <button className="qa" onClick={() => nav.go({ name: 'followups', filter: 'calls' })}>
          <span className="qa-ico">📞</span>Calls
        </button>
      </div>

      <section>
        <h2 className="sec">Calls to make today ({callList.length})</h2>
        {callList.length === 0 ? (
          <Empty>No follow-ups due or overdue. 🎉</Empty>
        ) : (
          <div className="list">
            {callList.slice(0, 8).map((f) => (
              <FollowUpRow key={f.id} f={f} />
            ))}
            {callList.length > 8 && (
              <button className="link-more" onClick={() => nav.go({ name: 'followups', filter: 'calls' })}>
                See all {callList.length}
              </button>
            )}
          </div>
        )}
      </section>

      <section>
        <h2 className="sec">Reminders due ({reminders.length})</h2>
        {reminders.length === 0 ? (
          <Empty>No reminders due.</Empty>
        ) : (
          <div className="list">
            {reminders.slice(0, 8).map((x) => (
              <TaskRow key={x.id} t={x} />
            ))}
            {reminders.length > 8 && (
              <button className="link-more" onClick={() => nav.go({ name: 'followups', filter: 'reminders' })}>
                See all {reminders.length}
              </button>
            )}
          </div>
        )}
      </section>

      {unverified.length + opsToCheck.length > 0 && (
        <section>
          <h2 className="sec">Needs your review ({unverified.length + opsToCheck.length})</h2>
          <div className="list">
            {opsToCheck.slice(0, 8).map((o) => {
              const p = get('patients', o.patient_id);
              if (!p) return null;
              return (
                <button key={o.id} className="row" onClick={() => nav.go({ name: 'operation', patientId: p.id, id: o.id })}>
                  <div className="row-main">
                    <div className="row-title">
                      Operation notes to check · {p.name} <span className="muted">{ageSex(p)}</span>
                    </div>
                    <div className="row-sub">
                      {o.procedure} · {fmtDate(o.date)}
                    </div>
                  </div>
                </button>
              );
            })}
            {unverified.slice(0, 8).map((h) => {
              const p = get('patients', h.patient_id);
              if (!p) return null;
              return (
                <button key={h.id} className="row" onClick={() => nav.go({ name: 'hpr', patientId: p.id, hprId: h.id })}>
                  <div className="row-main">
                    <div className="row-title">
                      HPR to verify · {p.name} <span className="muted">{ageSex(p)}</span>
                    </div>
                    <div className="row-sub">Report of {fmtDate(h.date)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2 className="sec">Seen today ({recent.length})</h2>
        {recent.length === 0 ? (
          <Empty>No OPD visits recorded today yet.</Empty>
        ) : (
          <div className="list">
            {recent.map((v) => {
              const p = get('patients', v.patient_id);
              if (!p) return null;
              return (
                <button key={v.id} className="row" onClick={() => nav.go({ name: 'patient', id: p.id })}>
                  <div className="row-main">
                    <div className="row-title">
                      {p.name} <span className="muted">{ageSex(p)}</span>
                    </div>
                    <div className="row-sub">{diagnosisText(primaryDiagnosis(p.id)) || v.chief_complaint || v.visit_type}</div>
                  </div>
                  <span className="pill">{v.visit_type}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function Tile({ n, label, tone, onClick }: { n: number; label: string; tone?: 'amber' | 'red'; onClick?: () => void }) {
  return (
    <button className={'tile' + (tone ? ' ' + tone : '')} onClick={onClick} disabled={!onClick}>
      <span className="tile-n">{n}</span>
      <span className="tile-l">{label}</span>
    </button>
  );
}
