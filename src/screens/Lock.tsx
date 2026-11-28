import { useEffect, useState } from 'react';
import { bioEnabled, lockedByHand, lockoutRemainingMs, readBackup, setup, setupFromBackup, unlock, unlockWithBio, updateSettings } from '../db';

function PinPad({ value, onChange, onDone, length = 6 }: { value: string; onChange: (v: string) => void; onDone: (v: string) => void; length?: number }) {
  const press = (d: string) => {
    if (value.length >= length) return;
    const v = value + d;
    onChange(v);
    if (v.length === length) setTimeout(() => onDone(v), 80);
  };
  return (
    <div className="pin">
      <div className="pin-dots" aria-label={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <span key={i} className={i < value.length ? 'on' : ''} />
        ))}
      </div>
      <div className="pin-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span />
        <button onClick={() => press('0')}>0</button>
        <button className="pin-del" onClick={() => onChange(value.slice(0, -1))} aria-label="Delete">
          ⌫
        </button>
      </div>
    </div>
  );
}

export function UnlockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  const [bio, setBio] = useState(false);

  useEffect(() => {
    const t = setInterval(async () => setWait(await lockoutRemainingMs()), 1000);
    lockoutRemainingMs().then(setWait);
    return () => clearInterval(t);
  }, []);

  const tryBio = async () => {
    setMsg('');
    setBusy(true);
    const ok = await unlockWithBio();
    setBusy(false);
    if (ok) onUnlocked();
    else setMsg('Fingerprint not used. Try again or enter your PIN.');
  };

  // Ask for the fingerprint straight away when the app opens; the PIN pad stays below.
  useEffect(() => {
    let live = true;
    bioEnabled().then((on) => {
      if (!live) return;
      setBio(on);
      if (on && !lockedByHand && document.visibilityState === 'visible') tryBio().then(() => setMsg(''));
    });
    // Coming back to the app after it locked itself in the background: ask again.
    let asked = false;
    const onShow = () => {
      if (document.visibilityState !== 'visible' || asked || lockedByHand) return;
      asked = true;
      bioEnabled().then((on) => {
        if (live && on) tryBio().then(() => setMsg(''));
      });
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onShow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tryPin = async (p: string) => {
    setBusy(true);
    const ok = await unlock(p);
    setBusy(false);
    if (ok) onUnlocked();
    else {
      setPin('');
      const w = await lockoutRemainingMs();
      setWait(w);
      setMsg(w > 0 ? 'Too many wrong PINs.' : 'Wrong PIN. Try again.');
    }
  };

  return (
    <div className="lock">
      <div className="lock-brand">
        <img src="icon.svg" alt="" width={56} height={56} />
        <h1>Onco Command Centre</h1>
        <p>Enter your PIN</p>
      </div>
      {wait > 0 ? (
        <p className="lock-msg">Too many wrong PINs. Try again in {Math.ceil(wait / 1000)} seconds.</p>
      ) : busy ? (
        <p className="lock-msg">Unlocking…</p>
      ) : (
        <>
          <p className="lock-msg">{msg}</p>
          {bio && (
            <button className="btn primary bio-btn" onClick={tryBio}>
              👆 Unlock with fingerprint
            </button>
          )}
          <PinPad value={pin} onChange={setPin} onDone={tryPin} />
        </>
      )}
    </div>
  );
}

export function SetupScreen({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'new' | 'restore'>('new');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [bpw, setBpw] = useState('');
  const [bpw2, setBpw2] = useState('');
  const [ack, setAck] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const pinOk = /^\d{6}$/.test(pin) && pin === pin2;

  const create = async () => {
    setErr('');
    if (!name.trim()) return setErr('Enter your name as it should appear on the home screen.');
    if (!pinOk) return setErr('PIN must be 6 digits, entered the same twice.');
    if (bpw.length < 8) return setErr('Backup password must be at least 8 characters.');
    if (bpw !== bpw2) return setErr('The two backup passwords do not match.');
    if (!ack) return setErr('Please tick the box about the backup password.');
    setBusy(true);
    await setup(pin, name.trim());
    await updateSettings({ backup_password: bpw });
    onDone();
  };

  const restore = async () => {
    setErr('');
    if (!file) return setErr('Choose your backup file.');
    if (!bpw) return setErr('Enter the backup password.');
    if (!pinOk) return setErr('Choose a 6-digit PIN for this phone, entered the same twice.');
    setBusy(true);
    try {
      const data = await readBackup(file, bpw);
      await setupFromBackup(pin, data, setProgress);
      await updateSettings({ backup_password: bpw });
      onDone();
    } catch (e) {
      setBusy(false);
      setErr((e as Error).message);
    }
  };

  return (
    <div className="setup">
      <div className="lock-brand">
        <img src="icon.svg" alt="" width={56} height={56} />
        <h1>Onco Command Centre</h1>
        <p>Your patient data stays on this phone, encrypted. Only an encrypted backup leaves it.</p>
      </div>
      <div className="seg">
        <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
          Start fresh
        </button>
        <button className={mode === 'restore' ? 'on' : ''} onClick={() => setMode('restore')}>
          Restore a backup
        </button>
      </div>

      {mode === 'new' ? (
        <div className="card">
          <label className="field">
            <span className="field-label">Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Simul" autoComplete="off" />
          </label>
          <PinFields pin={pin} setPin={setPin} pin2={pin2} setPin2={setPin2} />
          <label className="field">
            <span className="field-label">Backup password (8+ characters)</span>
            <input type="password" value={bpw} onChange={(e) => setBpw(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="field">
            <span className="field-label">Backup password again</span>
            <input type="password" value={bpw2} onChange={(e) => setBpw2(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="check">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>I have written the backup password down. Nobody can recover it, and without it my backups cannot be opened.</span>
          </label>
          {err && <p className="err">{err}</p>}
          <button className="btn primary block" disabled={busy} onClick={create}>
            {busy ? 'Setting up…' : 'Create my secure record'}
          </button>
        </div>
      ) : (
        <div className="card">
          <label className="field">
            <span className="field-label">Backup file (.occ)</span>
            <input type="file" accept=".occ,application/octet-stream,application/json" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          <label className="field">
            <span className="field-label">Backup password</span>
            <input type="password" value={bpw} onChange={(e) => setBpw(e.target.value)} />
          </label>
          <PinFields pin={pin} setPin={setPin} pin2={pin2} setPin2={setPin2} />
          {err && <p className="err">{err}</p>}
          {busy && progress && <p className="note">{progress}</p>}
          <button className="btn primary block" disabled={busy} onClick={restore}>
            {busy ? 'Restoring…' : 'Restore onto this phone'}
          </button>
        </div>
      )}
    </div>
  );
}

function PinFields({ pin, setPin, pin2, setPin2 }: { pin: string; setPin: (s: string) => void; pin2: string; setPin2: (s: string) => void }) {
  const clean = (s: string) => s.replace(/\D/g, '').slice(0, 6);
  return (
    <>
      <label className="field">
        <span className="field-label">Choose a 6-digit PIN</span>
        <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(clean(e.target.value))} autoComplete="new-password" />
      </label>
      <label className="field">
        <span className="field-label">PIN again</span>
        <input type="password" inputMode="numeric" value={pin2} onChange={(e) => setPin2(clean(e.target.value))} autoComplete="new-password" />
      </label>
    </>
  );
}
