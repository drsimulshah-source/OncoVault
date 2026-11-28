// Keeps the installed app up to date. The phone checks for a new version each time the app
// is opened or brought back, and every 30 minutes while open. A new version is installed
// straight away while the app is locked, or when the user taps "Install" on the update bar,
// so an update never interrupts a note being typed.
import { registerSW } from 'virtual:pwa-register';

let ready = false;
let apply: ((reload?: boolean) => Promise<void>) | null = null;
let reg: ServiceWorkerRegistration | undefined;
const listeners = new Set<() => void>();

export const updateReady = () => ready;
export function onUpdate(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export async function installUpdate() {
  if (apply) await apply(true);
}

/** Asks the server for a new version now. Resolves to true when one is ready to install. */
export async function checkForUpdate(): Promise<boolean> {
  try {
    await reg?.update();
  } catch {
    /* offline */
  }
  await new Promise((r) => setTimeout(r, 1500));
  return ready || !!reg?.waiting || !!reg?.installing;
}

export function startUpdates() {
  apply = registerSW({
    immediate: true,
    onNeedRefresh() {
      ready = true;
      listeners.forEach((l) => l());
    },
    onRegisteredSW(_url, r) {
      reg = r;
      if (!r) return;
      const check = () => {
        if (navigator.onLine !== false) r.update().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
      window.addEventListener('online', check);
      setInterval(check, 30 * 60_000);
    }
  });
}
