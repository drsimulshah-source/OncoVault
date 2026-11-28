import { createContext, ReactNode, useContext, useSyncExternalStore } from 'react';
import { getVersion, subscribe } from './db';
import { ReportKind } from './types';

export type Route =
  | { name: 'today' }
  | { name: 'patients'; q?: string }
  | { name: 'new-patient'; prefill?: string; then?: 'visit' }
  | { name: 'patient'; id: string; tab?: 'timeline' | 'photos' | 'reports' }
  | { name: 'edit-patient'; id: string }
  | { name: 'visit'; patientId: string; visitId?: string; scan?: boolean }
  | { name: 'operation'; patientId: string; id?: string; scan?: boolean }
  | { name: 'logbook' }
  | { name: 'diagnosis'; patientId: string; diagnosisId?: string }
  | { name: 'followups'; filter?: string }
  | { name: 'more' }
  | { name: 'backup' }
  | { name: 'audit' }
  | { name: 'photo-new'; patientId: string }
  | { name: 'photo'; id: string }
  | { name: 'photo-compare'; a: string; b: string }
  | { name: 'report-new'; patientId: string; kind?: ReportKind }
  | { name: 'report'; id: string }
  | { name: 'hpr'; patientId: string; hprId?: string; documentId?: string };

export interface Nav {
  route: Route;
  go: (r: Route) => void;
  replace: (r: Route) => void;
  back: () => void;
  toast: (msg: string) => void;
}

export const NavCtx = createContext<Nav>(null as unknown as Nav);
export const useNav = () => useContext(NavCtx);

/** Re-render whenever the data store changes. */
export function useStore() {
  return useSyncExternalStore(subscribe, getVersion);
}

export function Header({ title, sub, right, back = true }: { title: string; sub?: string; right?: ReactNode; back?: boolean }) {
  const nav = useNav();
  return (
    <header className="hdr">
      {back ? (
        <button className="hdr-back" onClick={nav.back} aria-label="Back">
          ‹
        </button>
      ) : (
        <span className="hdr-spacer" />
      )}
      <div className="hdr-title">
        <h1>{title}</h1>
        {sub && <div className="hdr-sub">{sub}</div>}
      </div>
      <div className="hdr-right">{right}</div>
    </header>
  );
}

/** A labelled form row. Use `group` for rows of chip buttons, so tapping the label does not press a chip. */
export function Field({ label, children, hint, group }: { label: string; children: ReactNode; hint?: string; group?: boolean }) {
  if (group)
    return (
      <div className="field" role="group" aria-label={label}>
        <span className="field-label">{label}</span>
        {children}
        {hint && <span className="field-hint">{hint}</span>}
      </div>
    );
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Chips<T extends string>({ options, value, onChange, multi }: { options: readonly T[]; value: T | T[] | undefined; onChange: (v: T | T[] | undefined) => void; multi?: boolean }) {
  const isOn = (o: T) => (Array.isArray(value) ? value.includes(o) : value === o);
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          type="button"
          key={o}
          className={'chip' + (isOn(o) ? ' on' : '')}
          onClick={() => {
            if (multi) {
              const arr = Array.isArray(value) ? value : [];
              onChange(arr.includes(o) ? arr.filter((x) => x !== o) : [...arr, o]);
            } else onChange(value === o ? undefined : o);
          }}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function statusClass(status: string) {
  if (['Lost to follow-up', 'Deceased', 'Recurrence'].includes(status)) return 'st-red';
  if (['Surveillance'].includes(status)) return 'st-green';
  if (['Workup ongoing', 'Treatment planned', 'Preoperative', 'New OPD'].includes(status)) return 'st-amber';
  return 'st-blue';
}

export function phoneLink(mobile: string) {
  return `tel:${mobile.replace(/[^\d+]/g, '')}`;
}
export function whatsappLink(mobile: string) {
  let d = mobile.replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  return `https://wa.me/${d}`;
}
