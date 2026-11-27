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
const DB_VERSION = 1;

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
    };
    req.onsuccess = () => {
      idb = req.result;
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

export function lock() {
  dataKey = null;
  cache.clear();
  notify();
}

async function loadAll() {
  if (!dataKey) throw new Error('locked');
  const rows = await tx<StoredRecord[]>('records', 'readonly', (s) => s.getAll() as IDBRequest<StoredRecord[]>);
  cache.clear();
  TABLES.forEach((t) => cache.set(t, new Map()));
  for (const r of rows || []) {
    const rec = await decryptJSON<Base>(dataKey, r);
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

// ---------- Encrypted backup ----------
export interface BackupFile {
  format: 'onco-cc-backup';
  version: 1;
  created_at: string;
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
  counts: Record<string, number>;
}

export async function makeBackup(password: string): Promise<{ blob: Blob; filename: string }> {
  const payload: Record<string, Base[]> = {};
  const counts: Record<string, number> = {};
  TABLES.forEach((t) => {
    payload[t] = all(t, true);
    counts[t] = payload[t].length;
  });
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, BACKUP_ITERATIONS);
  const box = await encryptJSON(key, payload);
  const file: BackupFile = {
    format: 'onco-cc-backup',
    version: 1,
    created_at: now(),
    salt: toB64(salt),
    iterations: BACKUP_ITERATIONS,
    ...box,
    counts
  };
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  await updateSettings({ last_backup_at: now() });
  await audit('settings', 'backup', 'backup', undefined, counts);
  return { blob: new Blob([JSON.stringify(file)], { type: 'application/octet-stream' }), filename: `oncocc-backup-${stamp}.occ` };
}

export async function readBackup(text: string, password: string): Promise<Record<string, Base[]>> {
  const file = JSON.parse(text) as BackupFile;
  if (file.format !== 'onco-cc-backup') throw new Error('This is not an Onco Command Centre backup file.');
  const key = await deriveKey(password, fromB64(file.salt), file.iterations);
  try {
    return await decryptJSON<Record<string, Base[]>>(key, file);
  } catch {
    throw new Error('Wrong backup password, or the file is damaged.');
  }
}

/** Replaces everything on this device with the backup's contents, keeping the current PIN. */
export async function restoreBackup(data: Record<string, Base[]>) {
  if (!dataKey) throw new Error('App is locked');
  await tx('records', 'readwrite', (s) => void s.clear());
  TABLES.forEach((t) => cache.set(t, new Map()));
  for (const t of TABLES) {
    for (const rec of data[t] || []) await writeRaw(t, rec);
  }
  await audit('settings', 'restore', 'import', undefined, Object.fromEntries(TABLES.map((t) => [t, (data[t] || []).length])));
  notify();
}

/** First-run restore: set a new PIN, then load the backup. */
export async function setupFromBackup(pin: string, data: Record<string, Base[]>) {
  const s = (data.settings?.[0] as Settings | undefined)?.doctor_name || 'Doctor';
  await setup(pin, s);
  await restoreBackup(data);
}
