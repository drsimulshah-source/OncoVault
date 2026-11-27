import { useState } from 'react';
import { all, get, now, put, softDelete, uid } from '../db';
import { CANCER_TREE, HISTOLOGIES, SYSTEMS } from '../data';
import { Diagnosis, Staging } from '../types';
import { Chips, Empty, Field, Header, useNav, useStore } from '../ui';
import { ageSex, fmtDate, stageText, today } from '../util';

const T_OPTS = ['X', 'is', '0', '1', '1a', '1b', '2', '3', '4', '4a', '4b'] as const;
const N_OPTS = ['X', '0', '1', '2', '2a', '2b', '2c', '3', '3a', '3b'] as const;
const M_OPTS = ['X', '0', '1'] as const;
const GRADES = ['Well differentiated', 'Moderately differentiated', 'Poorly differentiated', 'G1', 'G2', 'G3', 'Not applicable'] as const;

export function DiagnosisScreen({ patientId, diagnosisId }: { patientId: string; diagnosisId?: string }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const existing = diagnosisId ? get('diagnoses', diagnosisId) : undefined;
  const hasPrimary = all('diagnoses').some((d) => d.patient_id === patientId && d.is_primary && d.id !== diagnosisId);
  const [d, setD] = useState<Partial<Diagnosis>>(existing || { is_primary: !hasPrimary, laterality: undefined, date_of_diagnosis: today() });
  const [stg, setStg] = useState<Partial<Staging>>({ kind: 'Clinical', edition: 'AJCC 8', date: today() });
  const [err, setErr] = useState('');
  if (!p) return <Empty>Patient not found.</Empty>;

  const set = (k: keyof Diagnosis, v: unknown) => setD((x) => ({ ...x, [k]: v }));
  const sites = d.system ? Object.keys(CANCER_TREE[d.system] || {}) : [];
  const subsites = d.system && d.site ? CANCER_TREE[d.system]?.[d.site] || [] : [];
  const stagings = existing ? all('stagings').filter((s) => s.diagnosis_id === existing.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const stagingFilled = !!(stg.t || stg.n || stg.m || stg.stage_group);

  const save = async () => {
    setErr('');
    if (!d.system) return setErr('Choose a system.');
    const rec: Diagnosis = {
      ...(d as Diagnosis),
      id: existing?.id || uid(),
      created_at: existing?.created_at || now(),
      updated_at: now(),
      patient_id: patientId,
      system: d.system,
      is_primary: !!d.is_primary
    };
    if (rec.is_primary) {
      for (const o of all('diagnoses').filter((x) => x.patient_id === patientId && x.is_primary && x.id !== rec.id)) await put('diagnoses', { ...o, is_primary: false });
    }
    await put('diagnoses', rec);
    if (stagingFilled) {
      await put('stagings', { ...(stg as Staging), id: uid(), created_at: now(), updated_at: now(), diagnosis_id: rec.id, patient_id: patientId, date: stg.date || today(), kind: stg.kind || 'Clinical' });
    }
    if (p.status === 'New OPD' || p.status === 'Workup ongoing') {
      if (d.histology && d.histology !== 'Benign') await put('patients', { ...p, status: 'Diagnosis confirmed' });
    }
    nav.toast('Diagnosis saved');
    nav.replace({ name: 'patient', id: patientId });
  };

  const remove = async () => {
    if (!existing) return;
    if (!confirm('Remove this diagnosis? It can be restored from the audit log.')) return;
    await softDelete('diagnoses', existing.id);
    nav.replace({ name: 'patient', id: patientId });
  };

  return (
    <div className="screen">
      <Header title={existing ? 'Edit diagnosis' : 'Add diagnosis'} sub={`${p.name} · ${ageSex(p)}`} />
      <div className="card">
        <Field label="System *" group>
          <Chips options={SYSTEMS} value={d.system} onChange={(v) => setD((x) => ({ ...x, system: v as string, site: undefined, subsite: undefined }))} />
        </Field>
        {sites.length > 0 && (
          <Field label="Site" group>
            <Chips options={sites} value={d.site} onChange={(v) => setD((x) => ({ ...x, site: v as string, subsite: undefined }))} />
          </Field>
        )}
        {subsites.length > 0 && (
          <Field label="Subsite" group>
            <Chips options={subsites} value={d.subsite} onChange={(v) => set('subsite', v)} />
          </Field>
        )}
        <Field label="Laterality" group>
          <Chips options={['Right', 'Left', 'Bilateral', 'Midline', 'NA'] as const} value={d.laterality} onChange={(v) => set('laterality', v)} />
        </Field>
        <Field label="Histology">
          <input list="histologies" value={d.histology || ''} onChange={(e) => set('histology', e.target.value)} placeholder="Leave blank until confirmed" />
          <datalist id="histologies">
            {HISTOLOGIES.map((h) => (
              <option key={h} value={h} />
            ))}
          </datalist>
        </Field>
        <Field label="Grade" group>
          <Chips options={GRADES} value={d.grade as (typeof GRADES)[number]} onChange={(v) => set('grade', v)} />
        </Field>
        <div className="two">
          <Field label="Date of diagnosis">
            <input type="date" value={d.date_of_diagnosis || ''} max={today()} onChange={(e) => set('date_of_diagnosis', e.target.value)} />
          </Field>
          <Field label="Treatment intent">
            <select value={d.intent || ''} onChange={(e) => set('intent', e.target.value || undefined)}>
              <option value="">—</option>
              <option>Curative</option>
              <option>Palliative</option>
              <option>Undecided</option>
            </select>
          </Field>
        </div>
        <Field label="Biomarkers">
          <input value={d.biomarkers || ''} onChange={(e) => set('biomarkers', e.target.value)} placeholder="e.g. ER+ PR+ HER2-, PD-L1…" />
        </Field>
        <Field label="Comorbidities">
          <input value={d.comorbidities || ''} onChange={(e) => set('comorbidities', e.target.value)} placeholder="DM, HTN…" />
        </Field>
        <div className="two">
          <Field label="Previous cancer">
            <input value={d.previous_cancer || ''} onChange={(e) => set('previous_cancer', e.target.value)} />
          </Field>
          <Field label="Previous treatment">
            <input value={d.previous_treatment || ''} onChange={(e) => set('previous_treatment', e.target.value)} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={!!d.is_primary} onChange={(e) => set('is_primary', e.target.checked)} />
          <span>Main diagnosis for this patient</span>
        </label>
      </div>

      <div className="card">
        <strong>Add staging</strong>
        {stagings.length > 0 && (
          <ul className="stagings">
            {stagings.map((s) => (
              <li key={s.id}>
                {fmtDate(s.date)} · {s.kind}: {stageText(s)} <span className="muted small">{s.edition}</span>
              </li>
            ))}
          </ul>
        )}
        <Field label="Kind" group>
          <Chips options={['Clinical', 'Pathological', 'Post-neoadjuvant', 'Recurrence'] as const} value={stg.kind} onChange={(v) => setStg((x) => ({ ...x, kind: (v as Staging['kind']) || 'Clinical' }))} />
        </Field>
        <Field label="T" group>
          <Chips options={T_OPTS} value={stg.t as (typeof T_OPTS)[number]} onChange={(v) => setStg((x) => ({ ...x, t: v as string }))} />
        </Field>
        <Field label="N" group>
          <Chips options={N_OPTS} value={stg.n as (typeof N_OPTS)[number]} onChange={(v) => setStg((x) => ({ ...x, n: v as string }))} />
        </Field>
        <Field label="M" group>
          <Chips options={M_OPTS} value={stg.m as (typeof M_OPTS)[number]} onChange={(v) => setStg((x) => ({ ...x, m: v as string }))} />
        </Field>
        <div className="two">
          <Field label="Stage group" hint="Type it as you would write it">
            <input value={stg.stage_group || ''} onChange={(e) => setStg((x) => ({ ...x, stage_group: e.target.value }))} placeholder="IVA" />
          </Field>
          <Field label="Date">
            <input type="date" value={stg.date} max={today()} onChange={(e) => setStg((x) => ({ ...x, date: e.target.value }))} />
          </Field>
        </div>
        <Field label="Edition">
          <input value={stg.edition || ''} onChange={(e) => setStg((x) => ({ ...x, edition: e.target.value }))} />
        </Field>
        <p className="hint">A new stage is added alongside earlier ones. A pathological stage never replaces the clinical stage.</p>
      </div>

      {err && <p className="err">{err}</p>}
      {existing && (
        <button className="btn ghost danger block" onClick={remove}>
          Remove this diagnosis
        </button>
      )}
      <div className="sticky-save">
        <button className="btn primary block big" onClick={save}>
          Save diagnosis{stagingFilled ? ' + stage' : ''}
        </button>
      </div>
    </div>
  );
}
