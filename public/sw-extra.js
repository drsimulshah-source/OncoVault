// One-time switch-over from the first two versions, which replaced themselves silently.
// Those versions never ask a waiting update to start, so the first update installs itself.
// From then on, an update waits for the app to be locked or for the user to tap "Install".
self.addEventListener('install', (e) => {
  e.waitUntil(caches.has('oncocc-update-prompt').then((has) => (has ? undefined : self.skipWaiting())));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.open('oncocc-update-prompt'));
});
