import { ReactNode, useEffect, useRef, useState } from 'react';
import { blobUrl } from './db';
import { processImage, ProcessedImage } from './images';
import { Patient } from './types';
import { ageSex } from './util';

/** Shows an image from the encrypted store. */
export function SecureImg({ id, alt = '', className, onClick }: { id: string; alt?: string; className?: string; onClick?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    blobUrl(id).then((u) => live && setUrl(u)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id]);
  if (!url) return <div className={'img-ph ' + (className || '')} onClick={onClick} />;
  return <img src={url} alt={alt} className={className} onClick={onClick} draggable={false} />;
}

/** Shows an unsaved image (a Blob held in memory). */
export function BlobImg({ blob, className, onClick }: { blob: Blob; className?: string; onClick?: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} className={className} onClick={onClick} alt="" draggable={false} /> : null;
}

/** Pinch to zoom, drag to move, double tap to zoom in or out. */
export function Zoomable({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tf, setTf] = useState({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ d: number; s: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const lastTap = useRef(0);

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    if (p.length === 1) {
      const t = Date.now();
      if (t - lastTap.current < 300) {
        setTf((v) => (v.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }));
        lastTap.current = 0;
      } else lastTap.current = t;
    }
    const cx = p.reduce((a, b) => a + b.x, 0) / p.length;
    const cy = p.reduce((a, b) => a + b.y, 0) / p.length;
    const d = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
    start.current = { d, s: tf.s, cx, cy, x: tf.x, y: tf.y };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !start.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const st = start.current;
    const cx = p.reduce((a, b) => a + b.x, 0) / p.length;
    const cy = p.reduce((a, b) => a + b.y, 0) / p.length;
    let s = st.s;
    if (p.length > 1 && st.d > 0) s = Math.min(8, Math.max(1, (st.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / st.d));
    if (s === 1 && p.length === 1 && st.s === 1) return;
    setTf({ s, x: st.x + (cx - st.cx), y: st.y + (cy - st.cy) });
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    const p = [...pts.current.values()];
    if (p.length) {
      const cx = p.reduce((a, b) => a + b.x, 0) / p.length;
      const cy = p.reduce((a, b) => a + b.y, 0) / p.length;
      start.current = { d: 0, s: tf.s, cx, cy, x: tf.x, y: tf.y };
    } else {
      start.current = null;
      if (tf.s <= 1.02) setTf({ s: 1, x: 0, y: 0 });
    }
  };
  return (
    <div ref={ref} className="zoom" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="zoom-inner" style={{ transform: `translate(${tf.x}px, ${tf.y}px) scale(${tf.s})` }}>
        {children}
      </div>
    </div>
  );
}

export function Viewer({ id, onClose, caption }: { id: string; onClose: () => void; caption?: ReactNode }) {
  return (
    <div className="viewer">
      <button className="viewer-close" onClick={onClose} aria-label="Close">
        ✕
      </button>
      <Zoomable>
        <SecureImg id={id} className="viewer-img" />
      </Zoomable>
      {caption && <div className="viewer-cap">{caption}</div>}
    </div>
  );
}

interface ImageCaptureLike {
  takePhoto(): Promise<Blob>;
}
declare global {
  interface Window {
    ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike;
  }
}

/**
 * The in-app camera. Pictures go straight into the app's encrypted store and never into
 * the phone's gallery or Google Photos. The patient's name stays on screen the whole time.
 */
export function Camera({ patient, mode, title, onDone, onCancel }: { patient?: Patient; mode: 'photo' | 'page'; title: string; onDone: (shots: ProcessedImage[]) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [shots, setShots] = useState<ProcessedImage[]>([]);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState('');
  const [flash, setFlash] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera api');
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }
        });
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play().catch(() => undefined);
        }
      } catch (e) {
        setErr((e as Error).name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for this app in the phone settings, or use the buttons below.' : 'The in-app camera is not available here. Use the buttons below.');
      }
    })();
    return () => {
      stopped = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

  const add = async (src: Blob | HTMLCanvasElement) => {
    setBusy((n) => n + 1);
    try {
      const img = await processImage(src, mode);
      setShots((s) => [...s, img]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy((n) => n - 1);
    }
  };

  const snap = async () => {
    const v = video.current;
    const track = stream.current?.getVideoTracks()[0];
    if (!v || !track) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    if (window.ImageCapture) {
      try {
        const blob = await new window.ImageCapture(track).takePhoto();
        return add(blob);
      } catch {
        /* fall back to the video frame */
      }
    }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    add(c);
  };

  const fromFiles = async (files: FileList | null) => {
    for (const f of Array.from(files || [])) if (f.type.startsWith('image/')) await add(f);
  };

  return (
    <div className="camera">
      <div className="cam-banner">
        <div className="cam-name">{patient ? patient.name : 'New patient'}</div>
        <div className="cam-sub">{patient ? `${ageSex(patient)} · ${patient.code} · ${title}` : title}</div>
      </div>
      <div className="cam-view">
        <video ref={video} playsInline muted autoPlay className={flash ? 'flash' : ''} />
        {err && <div className="cam-err">{err}</div>}
        {mode === 'page' && !err && <div className="cam-guide">Fit the whole page in the frame, flat and well lit</div>}
      </div>
      {shots.length > 0 && (
        <div className="cam-strip">
          {shots.map((s, i) => (
            <div key={i} className="cam-thumb">
              <BlobImg blob={s.thumb} />
              <button onClick={() => setShots((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="cam-bar">
        <button className="cam-btn" onClick={onCancel}>
          Cancel
        </button>
        {!err ? (
          <button className="cam-shutter" onClick={snap} aria-label="Take picture" />
        ) : (
          <button className="cam-btn" onClick={() => camRef.current?.click()}>
            📷 Phone camera
          </button>
        )}
        <button className="cam-btn primary" disabled={!shots.length || busy > 0} onClick={() => onDone(shots)}>
          {busy > 0 ? '…' : `Done${shots.length ? ` (${shots.length})` : ''}`}
        </button>
      </div>
      <div className="cam-alt">
        <button className="link-more" onClick={() => fileRef.current?.click()}>
          Choose from files
        </button>
        {!err && (
          <button className="link-more" onClick={() => camRef.current?.click()}>
            Use the phone's camera app
          </button>
        )}
      </div>
      {!err && <div className="cam-note">The phone's own camera app may also keep a copy in your gallery. The camera above never does.</div>}
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => fromFiles(e.target.files)} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => fromFiles(e.target.files)} />
    </div>
  );
}
