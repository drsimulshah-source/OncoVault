import { useCallback, useEffect, useRef, useState } from 'react';
import { isSetUp, isUnlocked, lock, requestPersistentStorage, settings, subscribe } from './db';
import { NavCtx, Route } from './ui';
import { SetupScreen, UnlockScreen } from './screens/Lock';
import { Today } from './screens/Today';
import { PatientForm, Patients } from './screens/Patients';
import { PatientPage } from './screens/PatientPage';
import { VisitScreen } from './screens/Visit';
import { DiagnosisScreen } from './screens/DiagnosisScreen';
import { FollowUps } from './screens/FollowUps';
import { AuditScreen, BackupScreen, More } from './screens/More';
import { PhotoCompare, PhotoNew, PhotoScreen } from './screens/Photos';
import { ReportNew, ReportScreen } from './screens/Reports';
import { HprScreen } from './screens/Hpr';
import { dueTasks, openFollowUps, today } from './util';
import { installUpdate, onUpdate, updateReady } from './update';
import { prepareReader } from './ocr';
import { OperationScreen, Logbook } from './screens/Operations';

type Phase = 'loading' | 'setup' | 'locked' | 'open';

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading');

  useEffect(() => {
    isSetUp().then((s) => setPhase(s ? 'locked' : 'setup'));
    return subscribe(() => {
      if (!isUnlocked()) setPhase((p) => (p === 'open' ? 'locked' : p));
    });
  }, []);

  // Auto-lock when the app has been in the background for longer than the setting.
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && isUnlocked()) {
        const mins = settings()?.autolock_minutes || 2;
        if (Date.now() - hiddenAt > mins * 60_000) lock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // A new version installs at once while nothing is open; otherwise the user taps the update bar.
  const [upd, setUpd] = useState(updateReady());
  useEffect(() => onUpdate(() => setUpd(true)), []);
  useEffect(() => {
    if (upd && phase !== 'open') installUpdate();
  }, [upd, phase]);

  if (phase === 'loading') return <div className="lock" />;
  if (phase === 'setup')
    return (
      <SetupScreen
        onDone={() => {
          requestPersistentStorage();
          setPhase('open');
        }}
      />
    );
  if (phase === 'locked')
    return (
      <UnlockScreen
        onUnlocked={() => {
          requestPersistentStorage();
          setPhase('open');
        }}
      />
    );
  return <Shell />;
}

/** Shows the number of calls and reminders due on the app icon, where the phone supports it. */
function useBadge() {
  useEffect(() => {
    const n = openFollowUps().filter((f) => f.due_date <= today()).length + dueTasks().length;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (n && nav.setAppBadge) nav.setAppBadge(n).catch(() => undefined);
      else if (nav.clearAppBadge) nav.clearAppBadge().catch(() => undefined);
    } catch {
      /* not supported */
    }
  });
}

function Shell() {
  useBadge();
  const [upd, setUpd] = useState(updateReady());
  useEffect(() => onUpdate(() => setUpd(true)), []);
  useEffect(() => {
    const t = setTimeout(() => prepareReader(), 4000);
    return () => clearTimeout(t);
  }, []);
  const [stack, setStack] = useState<Route[]>([{ name: 'today' }]);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef<number>(0);
  const route = stack[stack.length - 1];

  // Hardware / browser back button pops our stack.
  useEffect(() => {
    history.replaceState({ depth: 0 }, '');
    const onPop = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((r: Route) => {
    history.pushState({}, '');
    setStack((s) => [...s, r]);
    window.scrollTo(0, 0);
  }, []);
  const replace = useCallback((r: Route) => setStack((s) => [...s.slice(0, -1), r]), []);
  const back = useCallback(() => {
    if (stack.length > 1) history.back();
  }, [stack.length]);
  const tab = (r: Route) => {
    setStack([{ name: 'today' }, ...(r.name === 'today' ? [] : [r])]);
    window.scrollTo(0, 0);
  };
  const toast = useCallback((m: string) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  let screen;
  switch (route.name) {
    case 'today':
      screen = <Today />;
      break;
    case 'patients':
      screen = <Patients q={route.q} />;
      break;
    case 'new-patient':
      screen = <PatientForm prefill={route.prefill} then={route.then} />;
      break;
    case 'edit-patient':
      screen = <PatientForm id={route.id} />;
      break;
    case 'patient':
      screen = <PatientPage key={route.id} id={route.id} tab={route.tab} />;
      break;
    case 'visit':
      screen = <VisitScreen key={route.visitId || route.patientId} patientId={route.patientId} visitId={route.visitId} scan={route.scan} />;
      break;
    case 'diagnosis':
      screen = <DiagnosisScreen key={route.diagnosisId || 'new'} patientId={route.patientId} diagnosisId={route.diagnosisId} />;
      break;
    case 'followups':
      screen = <FollowUps filter={route.filter} />;
      break;
    case 'more':
      screen = <More />;
      break;
    case 'backup':
      screen = <BackupScreen />;
      break;
    case 'audit':
      screen = <AuditScreen />;
      break;
    case 'operation':
      screen = <OperationScreen key={route.id || 'new'} patientId={route.patientId} id={route.id} scan={route.scan} />;
      break;
    case 'logbook':
      screen = <Logbook />;
      break;
    case 'photo-new':
      screen = <PhotoNew patientId={route.patientId} />;
      break;
    case 'photo':
      screen = <PhotoScreen key={route.id} id={route.id} />;
      break;
    case 'photo-compare':
      screen = <PhotoCompare a={route.a} b={route.b} />;
      break;
    case 'report-new':
      screen = <ReportNew patientId={route.patientId} kind={route.kind} />;
      break;
    case 'report':
      screen = <ReportScreen key={route.id} id={route.id} />;
      break;
    case 'hpr':
      screen = <HprScreen key={route.hprId || route.documentId || 'new'} patientId={route.patientId} hprId={route.hprId} documentId={route.documentId} />;
      break;
  }

  const root = stack.length > 1 ? stack[1].name : 'today';
  const active = stack.length === 1 ? 'today' : ['patients', 'followups', 'more'].includes(root) ? root : '';

  return (
    <NavCtx.Provider value={{ route, go, replace, back, toast }}>
      <main className="main">{screen}</main>
      <nav className="tabbar">
        <button className={active === 'today' ? 'on' : ''} onClick={() => tab({ name: 'today' })}>
          <span>🏠</span>Today
        </button>
        <button className={active === 'patients' ? 'on' : ''} onClick={() => tab({ name: 'patients' })}>
          <span>🔍</span>Patients
        </button>
        <button className="tab-plus" onClick={() => go({ name: 'patients' })} aria-label="New OPD">
          +
        </button>
        <button className={active === 'followups' ? 'on' : ''} onClick={() => tab({ name: 'followups', filter: 'calls' })}>
          <span>📅</span>Follow-ups
        </button>
        <button className={active === 'more' ? 'on' : ''} onClick={() => tab({ name: 'more' })}>
          <span>☰</span>More
        </button>
      </nav>
      {upd && (
        <button className="update-bar" onClick={() => installUpdate()}>
          <b>New version ready.</b> Save what you are typing, then tap here to install.
        </button>
      )}
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </NavCtx.Provider>
  );
}
