import { useMemo, useState } from 'react';
import { all, get, now, put, uid } from '../db';
import { STATUSES } from '../data';
import { Patient, Sex } from '../types';
import { Chips, Empty, Field, Header, statusClass, useNav, useStore } from '../ui';
import { ageSex, diagnosisText, digits, findDuplicates, fmtShort, nextPatientCode, patientVisits, primaryDiagnosis, search, today } from '../util';

export function Patients({ q: initial = '' }: { q?: string }) {
  useStore();
  const nav = useNav();
  const [q, setQ] = useState(initial);
  const hits = useMemo(() => search(q), [q, all('patients').length, all('opd_visits').length]);
  const recent = useMemo(
    () =>
      all('patients')
        .map((p) => ({ p, last: patientVisits(p.id)[0]?.date || p.created_at.slice(0, 10) }))
        .sort((a, b) => b.last.localeCompare(a.last))
        .slice(0, 25),
    [all('patients').length, all('opd_visits').length]
  );

  return (
    <div className="screen">
      <Header title="Patients" sub="Search by name, mobile, ID, UHID, diagnosis, stage" back={false} />
      <div className="searchbar">
        <input
          autoFocus
          type="search"
          placeholder="Name, mobile, SO-26-0001, buccal mucosa…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            nav.replace({ name: 'patients', q: e.target.value });
          }}
        />
      </div>
      <button className="btn primary block" onClick={() => nav.go({ name: 'new-patient', prefill: q, then: 'visit' })}>
        ➕ New patient{q ? ` “${q}”` : ''} → OPD
      </button>

      {q ? (
        hits.length === 0 ? (
          <Empty>No match for “{q}”. If this is a new patient, tap the button above.</Empty>
        ) : (
          <div className="list">
            {hits.map((h, i) => (
              <button key={i} className="row" onClick={() => nav.go(h.opId ? { name: 'operation', patientId: h.patient.id, id: h.opId } : h.docId ? { name: 'report', id: h.docId } : { name: 'patient', id: h.patient.id, tab: h.kind === 'HPR' ? 'reports' : undefined })}>
                <div className="row-main">
                  <div className="row-title">{h.label}</div>
                  <div className="row-sub">{h.sub}</div>
                </div>
                <span className="pill">{h.kind}</span>
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          <h2 className="sec">Recent</h2>
          {recent.length === 0 ? (
            <Empty>No patients yet. Tap “New patient” to add the first one.</Empty>
          ) : (
            <div className="list">
              {recent.map(({ p, last }) => (
                <button key={p.id} className="row" onClick={() => nav.go({ name: 'patient', id: p.id })}>
                  <div className="row-main">
                    <div className="row-title">
                      {p.name} <span className="muted">{ageSex(p)}</span>
                    </div>
                    <div className="row-sub">
                      {p.code} · {diagnosisText(primaryDiagnosis(p.id)) || 'No diagnosis yet'}
                    </div>
                  </div>
                  <div className="row-end">
                    <span className={'status ' + statusClass(p.status)}>{p.status}</span>
                    <span className="muted small">{fmtShort(last)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PatientForm({ id, prefill, then }: { id?: string; prefill?: string; then?: 'visit' }) {
  useStore();
  const nav = useNav();
  const existing = id ? get('patients', id) : undefined;
  const pre = prefill || '';
  const preIsMobile = digits(pre).length >= 6 && /^[\d\s+-]+$/.test(pre);
  const [p, setP] = useState<Partial<Patient>>(
    existing || {
      name: preIsMobile ? '' : pre,
      mobile: preIsMobile ? pre.trim() : '',
      status: 'New OPD',
      whatsapp: true,
      consent_photos: true,
      consent_whatsapp: true
    }
  );
  const [ageText, setAgeText] = useState(existing?.age != null ? String(existing.age) : '');
  const [consent, setConsent] = useState(!!existing?.consent_records);
  const [more, setMore] = useState(!!existing);
  const [err, setErr] = useState('');
  const [overrideDup, setOverrideDup] = useState(false);
  const set = (k: keyof Patient, v: unknown) => setP((x) => ({ ...x, [k]: v }));

  const age = ageText ? Number(ageText) : undefined;
  const dups = existing ? [] : findDuplicates({ name: p.name, mobile: p.mobile, age, uhid: p.uhid });

  const save = async () => {
    setErr('');
    if (!p.name?.trim()) return setErr('Name is required.');
    if (!p.sex) return setErr('Choose sex.');
    if (!p.dob && (age == null || isNaN(age) || age < 0 || age > 120)) return setErr('Enter age or date of birth.');
    if (digits(p.mobile).length < 10) return setErr('Enter a 10-digit mobile number.');
    if (dups.length && !overrideDup) return setErr('Possible existing patient below. Open it, or tap “Create new anyway”.');
    const rec: Patient = {
      ...(existing as Patient),
      ...(p as Patient),
      id: existing?.id || uid(),
      code: existing?.code || (await nextPatientCode()),
      created_at: existing?.created_at || now(),
      updated_at: now(),
      name: p.name!.trim(),
      age: p.dob ? undefined : age,
      age_recorded_on: p.dob ? undefined : existing?.age === age && existing?.age_recorded_on ? existing.age_recorded_on : today(),
      consent_records: consent ? existing?.consent_records || today() : undefined
    };
    await put('patients', rec);
    nav.toast(existing ? 'Patient updated' : `Patient ${rec.code} created`);
    if (existing) nav.back();
    else if (then === 'visit') nav.replace({ name: 'visit', patientId: rec.id });
    else nav.replace({ name: 'patient', id: rec.id });
  };

  return (
    <div className="screen">
      <Header title={existing ? 'Edit patient' : 'New patient'} sub={existing ? existing.code : 'Only the first four are required'} />
      <div className="card">
        <Field label="Name *">
          <input value={p.name || ''} onChange={(e) => set('name', e.target.value)} autoFocus={!existing && !p.name} autoCapitalize="words" />
        </Field>
        <Field label="Sex *" group>
          <Chips options={['M', 'F', 'O'] as Sex[]} value={p.sex} onChange={(v) => set('sex', v)} />
        </Field>
        <div className="two">
          <Field label="Age (years) *">
            <input inputMode="numeric" value={ageText} onChange={(e) => setAgeText(e.target.value.replace(/\D/g, '').slice(0, 3))} disabled={!!p.dob} />
          </Field>
          <Field label="or date of birth">
            <input type="date" value={p.dob || ''} max={today()} onChange={(e) => set('dob', e.target.value || undefined)} />
          </Field>
        </div>
        <Field label="Mobile *">
          <input type="tel" inputMode="tel" value={p.mobile || ''} onChange={(e) => set('mobile', e.target.value)} />
        </Field>

        {dups.length > 0 && (
          <div className="dup">
            <strong>Possible existing patient</strong>
            {dups.map((d) => (
              <button key={d.patient.id} className="row" onClick={() => nav.replace({ name: 'patient', id: d.patient.id })}>
                <div className="row-main">
                  <div className="row-title">
                    {d.patient.name} <span className="muted">{ageSex(d.patient)}</span>
                  </div>
                  <div className="row-sub">
                    {d.patient.code} · {d.patient.mobile} · {d.why}
                  </div>
                </div>
                <span className="pill">Open existing</span>
              </button>
            ))}
            <label className="check">
              <input type="checkbox" checked={overrideDup} onChange={(e) => setOverrideDup(e.target.checked)} />
              <span>This is a different person. Create new anyway.</span>
            </label>
          </div>
        )}

        <label className="check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Patient informed and consents to me keeping their records{existing?.consent_records ? ` (recorded ${existing.consent_records})` : ''}</span>
        </label>

        {!more ? (
          <button className="btn ghost block" onClick={() => setMore(true)}>
            + More details (optional)
          </button>
        ) : (
          <>
            <div className="two">
              <Field label="City">
                <input value={p.city || ''} onChange={(e) => set('city', e.target.value)} />
              </Field>
              <Field label="Alternate mobile">
                <input type="tel" value={p.alt_mobile || ''} onChange={(e) => set('alt_mobile', e.target.value)} />
              </Field>
            </div>
            <div className="two">
              <Field label="Hospital UHID / MRN">
                <input value={p.uhid || ''} onChange={(e) => set('uhid', e.target.value)} />
              </Field>
              <Field label="at hospital">
                <input value={p.uhid_hospital || ''} onChange={(e) => set('uhid_hospital', e.target.value)} />
              </Field>
            </div>
            <div className="two">
              <Field label="Referring doctor">
                <input value={p.referring_doctor || ''} onChange={(e) => set('referring_doctor', e.target.value)} />
              </Field>
              <Field label="Referral source">
                <input value={p.referral_source || ''} onChange={(e) => set('referral_source', e.target.value)} placeholder="Self, doctor, camp…" />
              </Field>
            </div>
            <Field label="Occupation">
              <input value={p.occupation || ''} onChange={(e) => set('occupation', e.target.value)} />
            </Field>
            <Field label="Address">
              <textarea rows={2} value={p.address || ''} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="Status">
              <select value={p.status} onChange={(e) => set('status', e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <label className="check">
              <input type="checkbox" checked={!!p.whatsapp} onChange={(e) => set('whatsapp', e.target.checked)} />
              <span>Uses WhatsApp on this number</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={!!p.consent_photos} onChange={(e) => set('consent_photos', e.target.checked)} />
              <span>Consents to clinical photographs</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={!!p.consent_whatsapp} onChange={(e) => set('consent_whatsapp', e.target.checked)} />
              <span>Consents to WhatsApp contact</span>
            </label>
            <Field label="Private note (only you see this)">
              <textarea rows={2} value={p.private_note || ''} onChange={(e) => set('private_note', e.target.value)} />
            </Field>
          </>
        )}
        {err && <p className="err">{err}</p>}
      </div>
      <div className="sticky-save">
        <button className="btn primary block big" onClick={save}>
          {existing ? 'Save changes' : then === 'visit' ? 'Save → start OPD visit' : 'Save patient'}
        </button>
      </div>
    </div>
  );
}
