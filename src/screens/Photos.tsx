import { useState } from 'react';
import { all, get, now, put, putBlob, softDelete, uid } from '../db';
import { ProcessedImage } from '../images';
import { BlobImg, Camera, SecureImg, Viewer, Zoomable } from '../media';
import { Photo, PhotoPhase } from '../types';
import { Chips, Empty, Field, Header, useNav, useStore } from '../ui';
import { ageSex, fmtDate, primaryDiagnosis, today } from '../util';

export const PHASES: PhotoPhase[] = ['Pre-treatment', 'Intra-op', 'Specimen', 'Post-op', 'Follow-up'];
const COMMON_SITES = ['Primary site', 'Neck', 'Wound', 'Flap', 'Donor site', 'Scar', 'Drain site'];

function siteOptions(patientId: string) {
  const d = primaryDiagnosis(patientId);
  const prior = all('photos').filter((p) => p.patient_id === patientId).map((p) => p.site || '');
  return [...new Set([...prior, d?.subsite || '', d?.site || '', ...COMMON_SITES].filter(Boolean))].slice(0, 12);
}

export function PhotoNew({ patientId }: { patientId: string }) {
  useStore();
  const nav = useNav();
  const p = get('patients', patientId);
  const [stage, setStage] = useState<'camera' | 'tag'>('camera');
  const [shots, setShots] = useState<ProcessedImage[]>([]);
  const [site, setSite] = useState('');
  const [phase, setPhase] = useState<PhotoPhase | undefined>();
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  if (!p) return <Empty>Patient not found.</Empty>;

  if (stage === 'camera')
    return (
      <Camera
        patient={p}
        mode="photo"
        title="Clinical photo"
        onCancel={() => (shots.length ? setStage('tag') : nav.back())}
        onDone={(s) => {
          setShots((x) => [...x, ...s]);
          setStage('tag');
        }}
      />
    );

  const save = async () => {
    setBusy(true);
    try {
      for (const s of shots) {
        const blob_id = await putBlob(s.full);
        const thumb_id = await putBlob(s.thumb);
        const rec: Photo = {
          id: uid(),
          created_at: now(),
          updated_at: now(),
          patient_id: patientId,
          taken_on: date,
          site: site.trim() || undefined,
          phase,
          description: desc.trim() || undefined,
          blob_id,
          thumb_id,
          width: s.width,
          height: s.height
        };
        await put('photos', rec);
      }
      nav.toast(`${shots.length} photo${shots.length > 1 ? 's' : ''} saved`);
      nav.replace({ name: 'patient', id: patientId, tab: 'photos' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header title="Clinical photos" sub={`${p.name} · ${ageSex(p)} · ${p.code}`} />
      {p.consent_photos !== true && (
        <div className="banner warn">
          <strong>Photo consent is not recorded for this patient.</strong>
          <div className="chips" style={{ marginTop: 8 }}>
            <button className="chip" onClick={() => put('patients', { ...p, consent_photos: true, consent_records: p.consent_records || today() })}>
              Patient consents (record now)
            </button>
          </div>
        </div>
      )}
      <div className="thumbs">
        {shots.map((s, i) => (
          <div key={i} className="thumb">
            <BlobImg blob={s.thumb} />
            <button className="thumb-x" onClick={() => setShots((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
              ✕
            </button>
          </div>
        ))}
        <button className="thumb add" onClick={() => setStage('camera')}>
          + More
        </button>
      </div>
      <div className="card">
        <Field label="Site" group>
          <Chips options={siteOptions(patientId)} value={site} onChange={(v) => setSite((v as string) || '')} />
          <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Or type the site" />
        </Field>
        <Field label="Phase" group>
          <Chips options={PHASES} value={phase} onChange={(v) => setPhase(v as PhotoPhase)} />
        </Field>
        <Field label="Description">
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Ulceroproliferative lesion, 3 x 2 cm" />
        </Field>
        <Field label="Date taken">
          <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} />
        </Field>
      </div>
      <div className="sticky-save">
        <button className="btn primary block big" disabled={busy || !shots.length} onClick={save}>
          {busy ? 'Encrypting…' : `Save ${shots.length} photo${shots.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </div>
  );
}

export function PhotoGallery({ patientId }: { patientId: string }) {
  useStore();
  const nav = useNav();
  const [compare, setCompare] = useState<string[] | null>(null);
  const photos = all('photos')
    .filter((x) => x.patient_id === patientId)
    .sort((a, b) => a.taken_on.localeCompare(b.taken_on) || a.created_at.localeCompare(b.created_at));
  if (!photos.length)
    return (
      <Empty>
        No photos yet.
        <br />
        <button className="btn primary" style={{ marginTop: 10 }} onClick={() => nav.go({ name: 'photo-new', patientId })}>
          📷 Take a photo
        </button>
      </Empty>
    );
  const groups = new Map<string, Photo[]>();
  for (const ph of photos) {
    const k = ph.site || 'No site';
    groups.set(k, [...(groups.get(k) || []), ph]);
  }
  const tap = (ph: Photo) => {
    if (!compare) return nav.go({ name: 'photo', id: ph.id });
    const next = compare.includes(ph.id) ? compare.filter((x) => x !== ph.id) : [...compare, ph.id];
    if (next.length === 2) {
      setCompare(null);
      nav.go({ name: 'photo-compare', a: next[0], b: next[1] });
    } else setCompare(next);
  };
  return (
    <div>
      <div className="row-actions">
        <button className="btn small" onClick={() => nav.go({ name: 'photo-new', patientId })}>
          📷 Add photos
        </button>
        {photos.length > 1 && (
          <button className={'btn small' + (compare ? ' primary' : '')} onClick={() => setCompare(compare ? null : [])}>
            {compare ? 'Tap two photos… (cancel)' : 'Compare two'}
          </button>
        )}
      </div>
      {[...groups.entries()].map(([site, list]) => (
        <div key={site}>
          <h3 className="sub-sec">
            {site} <span className="muted">({list.length})</span>
          </h3>
          <div className="thumbs">
            {list.map((ph) => (
              <button key={ph.id} className={'thumb' + (compare?.includes(ph.id) ? ' sel' : '')} onClick={() => tap(ph)}>
                <SecureImg id={ph.thumb_id} />
                <span className="thumb-cap">
                  {fmtDate(ph.taken_on)}
                  {ph.phase ? ` · ${ph.phase}` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PhotoScreen({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const ph = get('photos', id);
  const [full, setFull] = useState(false);
  const [edit, setEdit] = useState(false);
  if (!ph) return <Empty>Photo not found.</Empty>;
  const p = get('patients', ph.patient_id);
  const same = all('photos').filter((x) => x.patient_id === ph.patient_id && x.id !== id && (x.site || '') === (ph.site || ''));

  return (
    <div className="screen">
      <Header title={ph.site || 'Photo'} sub={`${p?.name || ''} · ${fmtDate(ph.taken_on)}${ph.phase ? ' · ' + ph.phase : ''}`} right={<button className="hdr-btn" onClick={() => setEdit(!edit)}>{edit ? 'Close' : 'Edit'}</button>} />
      <div className="photo-big" onClick={() => setFull(true)}>
        <SecureImg id={ph.blob_id} />
      </div>
      <p className="hint center">Tap the photo for full screen. Pinch to zoom.</p>
      {ph.description && !edit && <div className="card">{ph.description}</div>}
      {edit && <PhotoEdit ph={ph} onDone={() => setEdit(false)} />}
      {same.length > 0 && (
        <>
          <h3 className="sub-sec">Compare with another photo of this site</h3>
          <div className="thumbs">
            {same.map((x) => (
              <button key={x.id} className="thumb" onClick={() => nav.go({ name: 'photo-compare', a: x.taken_on <= ph.taken_on ? x.id : ph.id, b: x.taken_on <= ph.taken_on ? ph.id : x.id })}>
                <SecureImg id={x.thumb_id} />
                <span className="thumb-cap">{fmtDate(x.taken_on)}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <button
        className="btn danger block"
        onClick={async () => {
          if (!confirm('Remove this photo? It can be restored from the audit log.')) return;
          await softDelete('photos', id);
          nav.back();
        }}
      >
        Remove photo
      </button>
      {full && <Viewer id={ph.blob_id} onClose={() => setFull(false)} caption={`${fmtDate(ph.taken_on)}${ph.site ? ' · ' + ph.site : ''}${ph.phase ? ' · ' + ph.phase : ''}`} />}
    </div>
  );
}

function PhotoEdit({ ph, onDone }: { ph: Photo; onDone: () => void }) {
  const [site, setSite] = useState(ph.site || '');
  const [phase, setPhase] = useState<PhotoPhase | undefined>(ph.phase);
  const [desc, setDesc] = useState(ph.description || '');
  const [date, setDate] = useState(ph.taken_on);
  return (
    <div className="card">
      <Field label="Site" group>
        <Chips options={siteOptions(ph.patient_id)} value={site} onChange={(v) => setSite((v as string) || '')} />
        <input value={site} onChange={(e) => setSite(e.target.value)} />
      </Field>
      <Field label="Phase" group>
        <Chips options={PHASES} value={phase} onChange={(v) => setPhase(v as PhotoPhase)} />
      </Field>
      <Field label="Description">
        <input value={desc} onChange={(e) => setDesc(e.target.value)} />
      </Field>
      <Field label="Date taken">
        <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || ph.taken_on)} />
      </Field>
      <button
        className="btn primary block"
        onClick={async () => {
          await put('photos', { ...ph, site: site.trim() || undefined, phase, description: desc.trim() || undefined, taken_on: date });
          onDone();
        }}
      >
        Save changes
      </button>
    </div>
  );
}

export function PhotoCompare({ a, b }: { a: string; b: string }) {
  useStore();
  const A = get('photos', a);
  const B = get('photos', b);
  const [vertical, setVertical] = useState(false);
  if (!A || !B) return <Empty>Photo not found.</Empty>;
  const p = get('patients', A.patient_id);
  const one = (x: Photo) => (
    <div className="cmp-cell">
      <Zoomable>
        <SecureImg id={x.blob_id} />
      </Zoomable>
      <div className="cmp-cap">
        {fmtDate(x.taken_on)}
        {x.phase ? ` · ${x.phase}` : ''}
      </div>
    </div>
  );
  return (
    <div className="screen">
      <Header title="Compare" sub={p?.name} right={<button className="hdr-btn" onClick={() => setVertical(!vertical)}>{vertical ? 'Side by side' : 'One above the other'}</button>} />
      <div className={'cmp' + (vertical ? ' vertical' : '')}>
        {one(A)}
        {one(B)}
      </div>
      <p className="hint center">Pinch either photo to zoom.</p>
    </div>
  );
}
