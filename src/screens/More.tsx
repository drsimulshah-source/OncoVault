import { useEffect, useState } from 'react';
import { all, bioAvailable, bioEnabled, disableBio, enableBio, changePin, lock, makeBackup, readBackup, restoreBackup, settings, updateSettings } from '../db';
import { Field, Header, useNav, useStore } from '../ui';
import { daysBetween, fmtDate, today } from '../util';
import { checkForUpdate } from '../update';
import { prepareReader } from '../ocr';

export function More() {
  useStore();
  const nav = useNav();
  const s = settings();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState('');
  const [reader, setReader] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    prepareReader().then(setReader);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    navigator.storage?.estimate?.().then((e) => e.usage != null && setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB used`));
  }, []);

  return (
    <div className="screen">
      <Header title="More" back={false} />
      <div className="list">
        <button className="row" onClick={() => nav.go({ name: 'backup' })}>
          <div className="row-main">
            <div className="row-title">💾 Backup and restore</div>
            <div className="row-sub">{s.last_backup_at ? `Last backup ${fmtDate(s.last_backup_at.slice(0, 10))}` : 'No backup yet'}</div>
          </div>
        </button>
        <button className="row" onClick={() => nav.go({ name: 'followups', filter: 'reminders' })}>
          <div className="row-main">
            <div className="row-title">⏰ Reminders</div>
            <div className="row-sub">HPR pending, drain and suture removal, MDT, calls</div>
          </div>
        </button>
        <button className="row" onClick={() => nav.go({ name: 'logbook' })}>
          <div className="row-main">
            <div className="row-title">🔪 Operation log</div>
            <div className="row-sub">{all('surgeries').length} operations</div>
          </div>
        </button>
        <button className="row" onClick={() => lock(true)}>
          <div className="row-main">
            <div className="row-title">🔒 Lock now</div>
          </div>
        </button>
        <button className="row" onClick={() => nav.go({ name: 'audit' })}>
          <div className="row-main">
            <div className="row-title">🧾 Audit log</div>
            <div className="row-sub">Every change, with date and time</div>
          </div>
        </button>
      </div>
      <BioSetting />
      <Security />
      <div className="card">
        <strong>Preferences</strong>
        <Field label="Your name on the home screen">
          <input defaultValue={s.doctor_name} onBlur={(e) => e.target.value.trim() && updateSettings({ doctor_name: e.target.value.trim() })} />
        </Field>
        <Field label="Default hospital for new visits">
          <input defaultValue={s.default_hospital || ''} onBlur={(e) => updateSettings({ default_hospital: e.target.value.trim() || undefined })} />
        </Field>
        <Field label="Lock after the app is in the background for">
          <select value={s.autolock_minutes} onChange={(e) => updateSettings({ autolock_minutes: Number(e.target.value) })}>
            {[1, 2, 5, 10].map((m) => (
              <option key={m} value={m}>
                {m} minute{m > 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Remind me to back up when the last backup is older than">
          <select value={s.backup_reminder_days || 1} onChange={(e) => updateSettings({ backup_reminder_days: Number(e.target.value) })}>
            {[1, 2, 3, 7].map((m) => (
              <option key={m} value={m}>
                {m} day{m > 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="card small">
        <strong>About this app</strong>
        <p>Version {__APP_VERSION__}. All patient data, photos and reports are encrypted and stay on this phone. The app sends nothing to any server; the only copy that leaves is the encrypted backup you save.</p>
        <p>Text reader: {reader === null ? 'checking…' : reader ? 'stored on this phone, works offline' : 'downloading in the background (needs internet once)'}</p>
        <button
          className="btn block"
          disabled={checking}
          onClick={async () => {
            setChecking(true);
            const found = await checkForUpdate();
            setChecking(false);
            nav.toast(found ? 'New version found. Tap the bar at the bottom to install.' : navigator.onLine ? 'You have the latest version.' : 'No internet. Try again later.');
          }}
        >
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
        <p>
          Storage: {usage || 'unknown'} · {persisted === true ? 'protected from automatic clearing' : persisted === false ? 'not yet marked as protected (install the app to your home screen)' : 'status unknown'}
        </p>
        <p>
          {all('patients').length} patients · {all('opd_visits').length} visits · {all('follow_ups').length} follow-ups · {all('photos').length} photos · {all('documents').length} reports · {all('hpr_reports').length} HPRs
        </p>
      </div>
    </div>
  );
}

function BioSetting() {
  const nav = useNav();
  const [avail, setAvail] = useState<boolean | null>(null);
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    bioAvailable().then(setAvail);
    bioEnabled().then(setOn);
  }, []);
  if (avail === null) return null;
  const turnOn = async () => {
    setMsg('');
    if (!/^\d{6}$/.test(pin)) return setMsg('Enter your 6-digit PIN.');
    setBusy(true);
    const r = await enableBio(pin);
    setBusy(false);
    if (r === 'ok') {
      setOn(true);
      setAsking(false);
      setPin('');
      nav.toast('Fingerprint unlock is on');
    } else if (r === 'wrong-pin') setMsg('That PIN is not right.');
    else if (r === 'cancelled') setMsg('Fingerprint setup was cancelled. Try again.');
    else setMsg('This phone or browser cannot keep the data encrypted with a fingerprint, so it was not turned on. Keep using the PIN. Updating Chrome (Android) or iOS usually fixes this.');
  };
  return (
    <div className="card">
      <strong>👆 Unlock with fingerprint or Face ID</strong>
      {!avail ? (
        <p className="small muted">This phone has no fingerprint or face unlock that the app can use. Set one up in the phone's settings first, then come back here.</p>
      ) : on ? (
        <>
          <p className="small muted">On. The app asks for your fingerprint when it opens. Your PIN still works.</p>
          <button
            className="btn block"
            onClick={async () => {
              await disableBio();
              setOn(false);
              nav.toast('Fingerprint unlock is off');
            }}
          >
            Turn off
          </button>
        </>
      ) : !asking ? (
        <>
          <p className="small muted">Your data stays encrypted: the fingerprint unlocks a protected copy of the key inside the phone's secure chip. The PIN stays as the backup.</p>
          <button className="btn primary block" onClick={() => setAsking(true)}>
            Turn on
          </button>
        </>
      ) : (
        <>
          <Field label="Enter your PIN to turn it on">
            <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <button className="btn primary block" disabled={busy} onClick={turnOn}>
            {busy ? 'Waiting for fingerprint…' : 'Continue and touch the sensor'}
          </button>
        </>
      )}
      {msg && <p className="err">{msg}</p>}
    </div>
  );
}

function Security() {
  const nav = useNav();
  const [open, setOpen] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [c, setC] = useState('');
  const [msg, setMsg] = useState('');
  const clean = (s: string) => s.replace(/\D/g, '').slice(0, 6);
  const go = async () => {
    if (!/^\d{6}$/.test(b) || b !== c) return setMsg('New PIN must be 6 digits, the same twice.');
    const ok = await changePin(a, b);
    if (!ok) return setMsg('Current PIN is wrong.');
    setOpen(false);
    setA('');
    setB('');
    setC('');
    nav.toast('PIN changed');
  };
  return (
    <div className="card">
      {!open ? (
        <button className="btn ghost block" onClick={() => setOpen(true)}>
          Change PIN
        </button>
      ) : (
        <>
          <strong>Change PIN</strong>
          <Field label="Current PIN">
            <input type="password" inputMode="numeric" value={a} onChange={(e) => setA(clean(e.target.value))} />
          </Field>
          <Field label="New PIN">
            <input type="password" inputMode="numeric" value={b} onChange={(e) => setB(clean(e.target.value))} />
          </Field>
          <Field label="New PIN again">
            <input type="password" inputMode="numeric" value={c} onChange={(e) => setC(clean(e.target.value))} />
          </Field>
          {msg && <p className="err">{msg}</p>}
          <button className="btn primary block" onClick={go}>
            Change PIN
          </button>
        </>
      )}
    </div>
  );
}

export function BackupScreen() {
  useStore();
  const nav = useNav();
  const s = settings();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [rpw, setRpw] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [newPw, setNewPw] = useState('');
  const age = s.last_backup_at ? daysBetween(s.last_backup_at.slice(0, 10), today()) : null;

  const backup = async () => {
    if (!s.backup_password) return setMsg('Set a backup password below first.');
    setBusy(true);
    setMsg('');
    try {
      const { blob, filename } = await makeBackup(s.backup_password);
      const f = new File([blob], filename, { type: 'application/octet-stream' });
      if (navigator.canShare?.({ files: [f] })) {
        try {
          await navigator.share({ files: [f], title: filename });
          setMsg('Backup created. If you chose Drive, check it shows in your Google Drive backup folder.');
        } catch (e) {
          if ((e as Error).name === 'AbortError') setMsg('Sharing cancelled. Nothing was saved.');
          else download(blob, filename);
        }
      } else {
        download(blob, filename);
        setMsg(`Saved ${filename} to your Downloads. Upload it to your Google Drive backup folder.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!file) return setMsg('Choose a backup file.');
    if (confirmText !== 'REPLACE') return setMsg('Type REPLACE to confirm.');
    setBusy(true);
    try {
      const data = await readBackup(file, rpw || s.backup_password || '');
      await restoreBackup(data, setMsg);
      nav.toast('Backup restored');
      nav.replace({ name: 'today' });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header title="Backup and restore" />
      <div className="card">
        <p>
          {age === null ? 'You have not made a backup yet.' : `Last backup: ${fmtDate(s.last_backup_at!.slice(0, 10))} (${age === 0 ? 'today' : `${age} day${age > 1 ? 's' : ''} ago`}).`}
        </p>
        <p className="small muted">The backup is one file, encrypted on this phone with your backup password. It holds every record, photo and report page. Google can store it but cannot read it.</p>
        <button className="btn primary block big" disabled={busy} onClick={backup}>
          {busy ? 'Encrypting… (photos take a little longer)' : '💾 Back up now'}
        </button>
        <p className="hint">On the share screen, choose <b>Drive</b> and save into a folder such as “OncoCC backups”. Keep a few old backups; they are small.</p>
        {msg && !busy && <p className="note">{msg}</p>}
      </div>

      <div className="card">
        <strong>Backup password</strong>
        <p className="small muted">Stored only inside the encrypted app data so backups are one tap. Changing it affects new backups only; old backups still need the old password.</p>
        <Field label="New backup password (8+ characters)">
          <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
        </Field>
        <button
          className="btn block"
          onClick={async () => {
            if (newPw.length < 8) return setMsg('Backup password must be at least 8 characters.');
            await updateSettings({ backup_password: newPw });
            setNewPw('');
            nav.toast('Backup password changed. Write it down.');
          }}
        >
          Change backup password
        </button>
      </div>

      <div className="card">
        <strong>Restore from a backup</strong>
        <p className="small muted">This replaces everything on this phone with the backup's contents. Your PIN stays the same.</p>
        <Field label="Backup file (.occ)">
          <input type="file" accept=".occ,application/octet-stream,application/json" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </Field>
        <Field label="Password of that backup (blank = current one)">
          <input type="password" value={rpw} onChange={(e) => setRpw(e.target.value)} />
        </Field>
        <Field label="Type REPLACE to confirm">
          <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" />
        </Field>
        {busy && msg && <p className="note">{msg}</p>}
        <button className="btn danger block" disabled={busy} onClick={restore}>
          Restore and replace
        </button>
      </div>
    </div>
  );
}

function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export function AuditScreen() {
  useStore();
  const items = all('audit_log')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 300);
  const label = (t: string) =>
    ({ patients: 'Patient', opd_visits: 'OPD visit', follow_ups: 'Follow-up', diagnoses: 'Diagnosis', stagings: 'Stage', settings: 'App', hospitals: 'Hospital', photos: 'Photo', documents: 'Report', hpr_reports: 'HPR', tasks: 'Reminder', surgeries: 'Operation' })[t] || t;
  return (
    <div className="screen">
      <Header title="Audit log" sub="Most recent 300 changes" />
      <div className="list">
        {items.map((e) => {
          const changed = e.action === 'update' && e.before ? Object.keys(e.before as object).join(', ') : '';
          return (
            <div key={e.id} className="row static">
              <div className="row-main">
                <div className="row-title">
                  {label(e.table)} {e.action === 'import' ? 'restored from backup' : e.action}
                </div>
                <div className="row-sub">
                  {new Date(e.created_at).toLocaleString()}
                  {changed && ` · changed: ${changed}`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
