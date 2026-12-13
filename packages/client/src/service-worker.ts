/**
 * The worker build's service worker: precaches the files the build emitted so the app boots
 * without a network. Cached responses keep the host's isolation headers, which the server
 * worker requires.
 *
 * A new build installs beside the running one and takes over once every Study tab has
 * closed, so a session never mixes files from two builds; activating it removes older caches.
 */

// A module, so these names stay out of the client's global scope.
export {};

type ExtendableEvent = Event & { waitUntil(promise: Promise<unknown>): void };

type FetchEvent = ExtendableEvent & {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
};

/** The service worker scope members used here, which the client's DOM typings lack. */
type ServiceWorkerScope = {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
};

/** Written by the build: a digest of the files and their paths relative to the scope. */
declare const STUDY_SHELL: { version: string; files: string[] };

// Read once: the build substitutes the whole value at each use.
const { version, files } = STUDY_SHELL;

const worker = self as unknown as ServiceWorkerScope;

const { scope } = worker.registration;

// CacheStorage is shared by every service worker scope on this origin.
const prefix = `study-shell-${encodeURIComponent(scope)}:`;

const cacheName = `${prefix}${version}`;

const precached = new Set(files.map((file) => new URL(file, scope).href));

worker.addEventListener('install', (event) => {
  const requests = [...precached].map((url) => new Request(url, { cache: 'reload' }));

  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)));
});

worker.addEventListener('activate', (event) => {
  const stale = caches
    .keys()
    .then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(prefix) && name !== cacheName)
          .map((name) => caches.delete(name))
      )
    );

  // The first install also controls the page that registered it.
  event.waitUntil(stale.then(() => worker.clients.claim()));
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  // Every in-scope page is the single-page app, which the scope URL serves.
  if (request.mode === 'navigate' && request.url.startsWith(scope))
    event.respondWith(fromCache(scope, request));
  else if (precached.has(request.url)) event.respondWith(fromCache(request.url, request));
});

/** The cached `url`, which keeps the headers it was served with, or the network's if evicted. */
async function fromCache(url: string, request: Request): Promise<Response> {
  return (await (await caches.open(cacheName)).match(url)) ?? fetch(request);
}
