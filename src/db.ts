import {
  BACKUP_ITERATIONS,
  PIN_ITERATIONS,
  decryptJSON,
  deriveKey,
  encryptJSON,
  fromB64,
  newDataKey,
  randomBytes,
  toB64,
  unwrapDataKey,
  wrapDataKey
} from './crypto';
import { Base, TABLES, TableName, Tables, AuditEntry, Settings } from './types';

// ---------- IndexedDB plumbing ----------
const DB_NAME = 'onco-cc';
// Version 2 (part 2) adds the 'blobs' store for encrypted photos and report pages.
// Upgrading keeps every existing record untouched.
const DB_VERSION = 2;

interface StoredRecord {
  k: string; // `${table}:${id}`
  t: TableName;
  iv: string;
  ct: string;
}

interface Vault {
  salt: string;
  iterations: number;
  iv: string;
  wrapped: string;
  created_at: string;
}

let idb: IDBDatabase | null = null;

function openIdb(): Promise<IDBDatabase> {
  if (idb) return Promise.resolve(idb);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'k' });
    };
    req.onblocked = () => {
      // An older copy of the app is still open in another tab; it closes its connection on versionchange.
    };
    req.onsuccess = () => {
      idb = req.result;
      idb.onversionchange = () => {
        idb?.close();
        idb = null;
      };
      resolve(idb);
    };
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return openIdb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const r = fn(s);
        let result: T;
        if (r) r.onsuccess = () => (result = r.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const metaGet = <T>(key: string) => tx<T>('meta', 'readonly', (s) => s.get(key) as IDBRequest<T>);
const metaSet = (key: string, value: unknown) => tx('meta', 'readwrite', (s) => void s.put(value, key));

// ---------- In-memory state (decrypted, only while unlocked) ----------
let dataKey: CryptoKey | null = null;
const cache = new Map<TableName, Map<string, Base>>();
const listeners = new Set<() => void>();
let version = 0;

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const getVersion = () => version;
function notify() {
  version++;
  listeners.forEach((l) => l());
}

export const isUnlocked = () => dataKey !== null;

export async function isSetUp(): Promise<boolean> {
  return !!(await metaGet<Vault>('vault'));
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}

// ---------- PIN lockout ----------
export async function lockoutRemainingMs(): Promise<number> {
  const until = (await metaGet<number>('lockout_until')) || 0;
  return Math.max(0, until - Date.now());
}

async function registerFailure() {
  const n = ((await metaGet<number>('failures')) || 0) + 1;
  await metaSet('failures', n);
  if (n >= 5) await metaSet('lockout_until', Date.now() + 30_000 * 2 ** Math.min(n - 5, 8));
}

// ---------- Setup / unlock / lock ----------
export async function setup(pin: string, doctorName: string) {
  const salt = randomBytes(16);
  const wrapper = await deriveKey(pin, salt, PIN_ITERATIONS);
  const key = await newDataKey();
  const w = await wrapDataKey(key, wrapper);
  const vault: Vault = { salt: toB64(salt), iterations: PIN_ITERATIONS, ...w, created_at: new Date().toISOString() };
  await metaSet('vault', vault);
  await metaSet('failures', 0);
  await metaSet('bio', null); // a new data key: any old fingerprint unlock no longer applies
  dataKey = await unwrapDataKey(w, wrapper);
  await loadAll();
  const settings: Settings = {
    id: 'settings',
    created_at: now(),
    updated_at: now(),
    doctor_name: doctorName,
    patient_seq: 0,
    autolock_minutes: 2,
    backup_reminder_days: 1
  };
  await put('settings', settings);
}

export async function unlock(pin: string): Promise<boolean> {
  if ((await lockoutRemainingMs()) > 0) return false;
  const vault = await metaGet<Vault>('vault');
  if (!vault) return false;
  try {
    const wrapper = await deriveKey(pin, fromB64(vault.salt), vault.iterations);
    dataKey = await unwrapDataKey(vault, wrapper);
  } catch {
    await registerFailure();
    return false;
  }
  await metaSet('failures', 0);
  await metaSet('lockout_until', 0);
  await loadAll();
  return true;
}

// ---------- Fingerprint / Face ID unlock ----------
// Uses the phone's own passkey (WebAuthn) with the PRF extension: after a fingerprint or
// face check, the phone's secure hardware returns a secret that only this app can get.
// That secret wraps a copy of the data key, so the data stays encrypted exactly as with
// the PIN; no key is ever stored unprotected. The PIN keeps working as the fallback.

interface BioRecord {
  credId: string;
  prfSalt: string;
  iv: string;
  wrapped: string;
  created_at: string;
}

const bioInfo = 'oncocc-bio-unlock-v1';

async function prfKey(prf: ArrayBuffer): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode(bioInfo), info: new TextEncoder().encode('wrap') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer | ArrayBufferView } } };
const asBuf = (x: ArrayBuffer | ArrayBufferView): ArrayBuffer =>
  x instanceof ArrayBuffer ? x : (x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) as ArrayBuffer);

async function prfFromPasskey(credId: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [{ type: 'public-key', id: credId }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs
    }
  })) as PublicKeyCredential | null;
  const out = cred?.getClientExtensionResults() as PrfResults | undefined;
  const first = out?.prf?.results?.first;
  if (!first) throw new Error('nosupport');
  return asBuf(first);
}

export async function bioAvailable(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export async function bioEnabled(): Promise<boolean> {
  return !!(await metaGet<BioRecord | null>('bio'));
}

export async function disableBio() {
  await metaSet('bio', null);
}

/**
 * Turns on fingerprint unlock. Needs the PIN once, to make the protected copy of the key.
 * Returns 'ok', 'wrong-pin', 'cancelled' or 'unsupported'.
 */
export async function enableBio(pin: string): Promise<'ok' | 'wrong-pin' | 'cancelled' | 'unsupported'> {
  const vault = await metaGet<Vault>('vault');
  if (!vault) return 'wrong-pin';
  let key: CryptoKey;
  try {
    const w = await deriveKey(pin, fromB64(vault.salt), vault.iterations);
    key = await crypto.subtle.unwrapKey('raw', fromB64(vault.wrapped), w, { name: 'AES-GCM', iv: fromB64(vault.iv) }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  } catch {
    return 'wrong-pin';
  }
  const prfSalt = randomBytes(32);
  let credId: Uint8Array<ArrayBuffer>;
  let prf: ArrayBuffer | undefined;
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Onco Command Centre' },
        user: { id: randomBytes(16), name: 'OncoCC unlock', displayName: 'OncoCC unlock' },
        challenge: randomBytes(32),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs
      }
    })) as PublicKeyCredential | null;
    if (!cred) return 'cancelled';
    credId = new Uint8Array(cred.rawId);
    const ext = cred.getClientExtensionResults() as PrfResults;
    if (ext.prf?.enabled === false) return 'unsupported';
    if (ext.prf?.results?.first) prf = asBuf(ext.prf.results.first);
  } catch (e) {
    return (e as Error).name === 'NotAllowedError' ? 'cancelled' : 'unsupported';
  }
  if (!prf) {
    // Some phones only give the secret on the first sign-in, so ask for the fingerprint once more.
    try {
      prf = await prfFromPasskey(credId, prfSalt);
    } catch (e) {
      return (e as Error).message === 'nosupport' ? 'unsupported' : 'cancelled';
    }
  }
  const wrapper = await prfKey(prf);
  const w = await wrapDataKey(key, wrapper);
  const rec: BioRecord = { credId: toB64(credId), prfSalt: toB64(prfSalt), ...w, created_at: now() };
  await metaSet('bio', rec);
  return 'ok';
}

/** Unlocks with the fingerprint. Returns false if cancelled or not recognised; the PIN still works. */
export async function unlockWithBio(): Promise<boolean> {
  const rec = await metaGet<BioRecord | null>('bio');
  if (!rec) return false;
  try {
    const prf = await prfFromPasskey(fromB64(rec.credId), fromB64(rec.prfSalt));
    dataKey = await unwrapDataKey(rec, await prfKey(prf));
  } catch {
    return false;
  }
  await metaSet('failures', 0);
  await metaSet('lockout_until', 0);
  await loadAll();
  return true;
}

export async function changePin(oldPin: string, newPin: string): Promise<boolean> {
  const vault = await metaGet<Vault>('vault');
  if (!vault) return false;
  let key: CryptoKey;
  try {
    const oldWrapper = await deriveKey(oldPin, fromB64(vault.salt), vault.iterations);
    // Unwrap as extractable so it can be re-wrapped.
    key = await crypto.subtle.unwrapKey(
      'raw',
      fromB64(vault.wrapped),
      oldWrapper,
      { name: 'AES-GCM', iv: fromB64(vault.iv) },
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
  } catch {
    return false;
  }
  const salt = randomBytes(16);
  const wrapper = await deriveKey(newPin, salt, PIN_ITERATIONS);
  const w = await wrapDataKey(key, wrapper);
  await metaSet('vault', { ...vault, salt: toB64(salt), iterations: PIN_ITERATIONS, ...w });
  return true;
}

// True after "Lock now", so the lock screen waits for a tap instead of asking for the fingerprint at once.
export let lockedByHand = false;

export function lock(byHand = false) {
  lockedByHand = byHand;
  dataKey = null;
  cache.clear();
  clearBlobUrls();
  notify();
}

async function loadAll() {
  if (!dataKey) throw new Error('locked');
  const rows = await tx<StoredRecord[]>('records', 'readonly', (s) => s.getAll() as IDBRequest<StoredRecord[]>);
  cache.clear();
  TABLES.forEach((t) => cache.set(t, new Map()));
  for (const r of rows || []) {
    const rec = await decryptJSON<Base>(dataKey, r);
    if (!cache.has(r.t)) cache.set(r.t, new Map());
    cache.get(r.t)!.set(rec.id, rec);
  }
  notify();
}

// ---------- Record API ----------
export const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();

export function all<T extends TableName>(table: T, includeDeleted = false): Tables[T][] {
  const m = cache.get(table);
  if (!m) return [];
  const out = [...m.values()] as Tables[T][];
  return includeDeleted ? out : out.filter((r) => !r.deleted_at);
}

export function get<T extends TableName>(table: T, id: string): Tables[T] | undefined {
  return cache.get(table)?.get(id) as Tables[T] | undefined;
}

async function writeRaw(table: TableName, rec: Base) {
  if (!dataKey) throw new Error('App is locked');
  const box = await encryptJSON(dataKey, rec);
  const row: StoredRecord = { k: `${table}:${rec.id}`, t: table, ...box };
  await tx('records', 'readwrite', (s) => void s.put(row));
  if (!cache.has(table)) cache.set(table, new Map());
  cache.get(table)!.set(rec.id, rec);
}

async function audit(table: TableName, recordId: string, action: AuditEntry['action'], before?: unknown, after?: unknown) {
  const e: AuditEntry = { id: uid(), created_at: now(), updated_at: now(), table, record_id: recordId, action, before, after };
  await writeRaw('audit_log', e);
}

export async function put<T extends TableName>(table: T, rec: Tables[T]): Promise<Tables[T]> {
  const before = get(table, rec.id);
  const next = { ...rec, updated_at: now(), created_at: rec.created_at || now() } as Tables[T];
  await writeRaw(table, next);
  if (table !== 'audit_log' && table !== 'settings') {
    await audit(table, rec.id, before ? 'update' : 'create', before ? diff(before, next) : undefined, before ? undefined : next);
  }
  notify();
  return next;
}

export async function softDelete(table: TableName, id: string) {
  const rec = get(table, id);
  if (!rec) return;
  await writeRaw(table, { ...rec, deleted_at: now(), updated_at: now() });
  await audit(table, id, 'delete');
  notify();
}

export async function restoreDeleted(table: TableName, id: string) {
  const rec = cache.get(table)?.get(id);
  if (!rec) return;
  await writeRaw(table, { ...rec, deleted_at: null, updated_at: now() });
  await audit(table, id, 'restore');
  notify();
}

function diff(a: Base, b: Base) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.forEach((k) => {
    if (k === 'updated_at') return;
    const x = (a as unknown as Record<string, unknown>)[k];
    const y = (b as unknown as Record<string, unknown>)[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) out[k] = { from: x, to: y };
  });
  return out;
}

export function settings(): Settings {
  return get('settings', 'settings') as Settings;
}

export async function updateSettings(patch: Partial<Settings>) {
  await put('settings', { ...settings(), ...patch });
}

// ---------- Encrypted blob store (photos, report pages) ----------
// Each image is encrypted with the same data key as the records, and is read
// only when it is shown, so unlocking stays fast however many photos there are.

interface StoredBlob {
  k: string;
  iv: Uint8Array<ArrayBuffer>;
  ct: ArrayBuffer;
  mime: string;
}

export async function putBlob(data: Blob | ArrayBuffer, mime?: string, id: string = uid()): Promise<string> {
  if (!dataKey) throw new Error('App is locked');
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dataKey, bytes);
  const row: StoredBlob = { k: id, iv, ct, mime: mime || (data instanceof Blob ? data.type : '') || 'application/octet-stream' };
  await tx('blobs', 'readwrite', (s) => void s.put(row));
  return id;
}

export async function getBlob(id: string): Promise<Blob | null> {
  if (!dataKey) throw new Error('App is locked');
  const row = await tx<StoredBlob | undefined>('blobs', 'readonly', (s) => s.get(id) as IDBRequest<StoredBlob | undefined>);
  if (!row) return null;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, dataKey, row.ct);
  return new Blob([pt], { type: row.mime });
}

const blobUrls = new Map<string, Promise<string | null>>();

/** A temporary in-memory URL for showing an encrypted image. Cleared when the app locks. */
export function blobUrl(id: string): Promise<string | null> {
  let p = blobUrls.get(id);
  if (!p) {
    p = getBlob(id).then((b) => (b ? URL.createObjectURL(b) : null));
    blobUrls.set(id, p);
    p.catch(() => blobUrls.delete(id));
  }
  return p;
}

function clearBlobUrls() {
  blobUrls.forEach((p) => p.then((u) => u && URL.revokeObjectURL(u)).catch(() => undefined));
  blobUrls.clear();
}

async function blobKeys(): Promise<string[]> {
  return tx<IDBValidKey[]>('blobs', 'readonly', (s) => s.getAllKeys()).then((k) => (k || []) as string[]);
}

export async function blobCount(): Promise<number> {
  return tx<number>('blobs', 'readonly', (s) => s.count());
}

// ---------- Encrypted backup ----------
// Version 2 file layout (binary, so photos do not need to be held as text):
//   "OCC2" | u32 header length | header JSON (salt, iterations, counts; not secret)
//   then sections, each: u32 ciphertext length | 12-byte IV | AES-GCM ciphertext
//   section 0 = all records as JSON; each further section = one image.
// The header is bound to every section as additional data, so it cannot be altered.
// Version 1 files (part 1, plain JSON text) can still be restored.

export interface BackupHeader {
  format: 'onco-cc-backup';
  version: 2;
  created_at: string;
  salt: string;
  iterations: number;
  counts: Record<string, number>;
  blobs: number;
}

interface BackupFileV1 {
  format: 'onco-cc-backup';
  version: 1;
  created_at: string;
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
  counts: Record<string, number>;
}

const MAGIC = 'OCC2';
const enc = new TextEncoder();
const dec = new TextDecoder();

function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}

export async function makeBackup(password: string): Promise<{ blob: Blob; filename: string }> {
  if (!dataKey) throw new Error('App is locked');
  const payload: Record<string, Base[]> = {};
  const counts: Record<string, number> = {};
  TABLES.forEach((t) => {
    payload[t] = all(t, true);
    counts[t] = payload[t].length;
  });
  const ids = await blobKeys();
  const salt = randomBytes(16);
  const header: BackupHeader = { format: 'onco-cc-backup', version: 2, created_at: now(), salt: toB64(salt), iterations: BACKUP_ITERATIONS, counts, blobs: ids.length };
  const headerBytes = enc.encode(JSON.stringify(header));
  const key = await deriveKey(password, salt, BACKUP_ITERATIONS);

  const chunks: Blob[] = [];
  let parts: BlobPart[] = [enc.encode(MAGIC), u32(headerBytes.length), headerBytes];
  let pending = 0;
  const section = async (bytes: Uint8Array<ArrayBuffer>) => {
    const iv = randomBytes(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: headerBytes }, key, bytes);
    parts.push(u32(ct.byteLength), iv, ct);
    pending += ct.byteLength;
    // Hand finished parts to a Blob regularly so the browser can keep them out of memory.
    if (pending > 16 * 1024 * 1024) {
      chunks.push(new Blob(parts));
      parts = [];
      pending = 0;
    }
  };

  await section(enc.encode(JSON.stringify(payload)));
  for (const id of ids) {
    const b = await getBlob(id);
    if (!b) continue;
    const idB = enc.encode(id);
    const mimeB = enc.encode(b.type);
    const data = new Uint8Array(await b.arrayBuffer());
    const entry = new Uint8Array(new ArrayBuffer(4 + idB.length + mimeB.length + data.length));
    entry[0] = idB.length >> 8;
    entry[1] = idB.length & 255;
    entry.set(idB, 2);
    entry[2 + idB.length] = mimeB.length >> 8;
    entry[3 + idB.length] = mimeB.length & 255;
    entry.set(mimeB, 4 + idB.length);
    entry.set(data, 4 + idB.length + mimeB.length);
    await section(entry);
  }
  chunks.push(new Blob(parts));

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  await updateSettings({ last_backup_at: now() });
  await audit('settings', 'backup', 'backup', undefined, { ...counts, images: ids.length });
  return { blob: new Blob(chunks, { type: 'application/octet-stream' }), filename: `oncocc-backup-${stamp}.occ` };
}

export interface BackupData {
  records: Record<string, Base[]>;
  /** Yields every image in the backup; empty for part 1 backups. */
  images: () => AsyncGenerator<{ id: string; mime: string; data: ArrayBuffer }>;
  imageCount: number;
}

/** Opens a backup file and checks the password. Images are read later, while restoring. */
export async function readBackup(file: Blob, password: string): Promise<BackupData> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (dec.decode(head) !== MAGIC) return readBackupV1(await file.text(), password);

  const notOurs = () => new Error('This is not an Onco Command Centre backup file.');
  const hlen = new DataView(await file.slice(4, 8).arrayBuffer()).getUint32(0);
  if (hlen <= 0 || hlen > 1_000_000) throw notOurs();
  const headerBytes = new Uint8Array(await file.slice(8, 8 + hlen).arrayBuffer());
  let header: BackupHeader;
  try {
    header = JSON.parse(dec.decode(headerBytes));
  } catch {
    throw notOurs();
  }
  if (header.format !== 'onco-cc-backup' || header.version !== 2) throw notOurs();
  const key = await deriveKey(password, fromB64(header.salt), header.iterations);

  const readSection = async (offset: number): Promise<{ plain: ArrayBuffer; next: number } | null> => {
    if (offset >= file.size) return null;
    const len = new DataView(await file.slice(offset, offset + 4).arrayBuffer()).getUint32(0);
    const iv = new Uint8Array(await file.slice(offset + 4, offset + 16).arrayBuffer());
    const ct = await file.slice(offset + 16, offset + 16 + len).arrayBuffer();
    if (ct.byteLength !== len) throw new Error('The backup file is incomplete (it may not have finished uploading or downloading).');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: headerBytes }, key, ct);
    return { plain, next: offset + 16 + len };
  };

  const first = 8 + hlen;
  let sec0;
  try {
    sec0 = await readSection(first);
  } catch (e) {
    if ((e as Error).message.startsWith('The backup file is incomplete')) throw e;
    throw new Error('Wrong backup password, or the file is damaged.');
  }
  if (!sec0) throw notOurs();
  const records = JSON.parse(dec.decode(sec0.plain)) as Record<string, Base[]>;
  const start = sec0.next;

  async function* images() {
    let off = start;
    for (;;) {
      let s;
      try {
        s = await readSection(off);
      } catch (e) {
        if ((e as Error).message.startsWith('The backup file is incomplete')) throw e;
        throw new Error('The backup file is damaged (an image could not be read).');
      }
      if (!s) return;
      const b = new Uint8Array(s.plain);
      const il = (b[0] << 8) | b[1];
      const id = dec.decode(b.subarray(2, 2 + il));
      const ml = (b[2 + il] << 8) | b[3 + il];
      const mime = dec.decode(b.subarray(4 + il, 4 + il + ml));
      yield { id, mime, data: s.plain.slice(4 + il + ml) };
      off = s.next;
    }
  }
  return { records, images, imageCount: header.blobs };
}

async function readBackupV1(text: string, password: string): Promise<BackupData> {
  let file: BackupFileV1;
  try {
    file = JSON.parse(text) as BackupFileV1;
  } catch {
    throw new Error('This is not an Onco Command Centre backup file.');
  }
  if (file.format !== 'onco-cc-backup') throw new Error('This is not an Onco Command Centre backup file.');
  const key = await deriveKey(password, fromB64(file.salt), file.iterations);
  let records: Record<string, Base[]>;
  try {
    records = await decryptJSON<Record<string, Base[]>>(key, file);
  } catch {
    throw new Error('Wrong backup password, or the file is damaged.');
  }
  // eslint-disable-next-line require-yield
  async function* images(): AsyncGenerator<{ id: string; mime: string; data: ArrayBuffer }> {
    return;
  }
  return { records, images, imageCount: 0 };
}

/**
 * Replaces everything on this device with the backup's contents, keeping the current PIN.
 * Every image is checked first, so a damaged file stops before anything is erased.
 */
async function verifyImages(data: BackupData, onProgress?: (msg: string) => void) {
  let n = 0;
  for await (const _img of data.images()) {
    n++;
    if (n % 10 === 0) onProgress?.(`Checking images ${n} of ${data.imageCount}…`);
  }
}

export async function restoreBackup(data: BackupData, onProgress?: (msg: string) => void, checked = false) {
  if (!dataKey) throw new Error('App is locked');
  if (!checked && data.imageCount > 0) await verifyImages(data, onProgress);
  onProgress?.('Restoring records…');
  await tx('records', 'readwrite', (s) => void s.clear());
  await tx('blobs', 'readwrite', (s) => void s.clear());
  clearBlobUrls();
  TABLES.forEach((t) => cache.set(t, new Map()));
  const recs = data.records;
  for (const t of TABLES) {
    for (const rec of recs[t] || []) await writeRaw(t, rec);
  }
  let n = 0;
  for await (const img of data.images()) {
    await putBlob(img.data, img.mime, img.id);
    n++;
    if (n % 10 === 0) onProgress?.(`Restoring images ${n} of ${data.imageCount}…`);
  }
  await audit('settings', 'restore', 'import', undefined, { ...Object.fromEntries(TABLES.map((t) => [t, (recs[t] || []).length])), images: n });
  notify();
}

/** First-run restore: set a new PIN, then load the backup. */
export async function setupFromBackup(pin: string, data: BackupData, onProgress?: (msg: string) => void) {
  const s = (data.records.settings?.[0] as Settings | undefined)?.doctor_name || 'Doctor';
  if (data.imageCount > 0) await verifyImages(data, onProgress);
  await setup(pin, s);
  await restoreBackup(data, onProgress, true);
}
