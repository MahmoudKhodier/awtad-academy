// package.mjs supplies RELEASE and FILES. Nothing outside this scope is stored.
const scope = self.registration.scope;
const prefix = 'awtad-web:' + encodeURIComponent(scope) + ':';
const cacheName = prefix + RELEASE;
const index = new URL('index.html', scope).href;
const marker = new URL('.awtad-mounted', scope).href;
const urls = new Map(Object.entries(FILES).map(([path, integrity]) => [new URL(path, scope).href, integrity]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      // One atomic, integrity-checked batch. A missing or stale file must
      // never displace a working release.
      await cache.addAll(Array.from(urls, ([url, integrity]) => new Request(url, {
        integrity, cache: 'reload', credentials: 'omit', redirect: 'error', mode: 'same-origin',
      })));
    } catch (error) {
      if (!await cache.match(index)) await caches.delete(cacheName);
      throw error;
    }
    await self.skipWaiting();
  })());
});

const cached = (name, url) => caches.match(url, { cacheName: name });
async function backup() {
  // A downloaded version that never mounted React isn't a recovery point.
  for (const name of (await caches.keys()).reverse()) {
    if (name !== cacheName && name.startsWith(prefix) &&
        await cached(name, marker) && await cached(name, index)) return name;
  }
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = await backup();
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName && name !== keep)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Deleting only the failed candidate quarantines it until the worker changes.
// The surviving cache remains available even after a worker process restart.
async function status(action, version) {
  let current = await cached(cacheName, index) ? cacheName : undefined;
  if (current && version === RELEASE) {
    const mounted = await cached(current, marker);
    if (!mounted && action === 'mounted') {
      const cache = await caches.open(current);
      await cache.put(marker, new Response(String(Date.now())));
    } else if (!mounted && action === 'reject' && await backup()) {
      await caches.delete(current);
      current = undefined;
    }
  }
  const name = current || await backup();
  if (!name) return { error: true };
  const saved = await cached(name, marker);
  return { version: name.slice(prefix.length), recovered: !current, appliedAt: saved && Number(await saved.text()) };
}

// A mount and a rejection from different tabs must not both observe a missing
// marker. Finish each decision before the next one reads the release cache.
let decisions = Promise.resolve();
self.addEventListener('message', event => {
  const { action, version } = event.data ?? {};
  const source = event.source?.url?.split('#', 1)[0];
  if (event.data?.type !== 'awtad-update' || !event.ports[0] ||
      (source !== scope && source !== index) || !['status', 'mounted', 'reject'].includes(action)) return;
  decisions = decisions.then(() => status(action, version)).catch(() => ({ error: true }));
  event.waitUntil(decisions.then(result => event.ports[0].postMessage(result)));
});

async function fromRelease(request, url) {
  try {
    const hit = await cached(cacheName, url);
    if (hit) return hit;
    // An already open tab can still request a versioned asset after activation.
    const previous = await backup();
    const fallback = previous && await cached(previous, url);
    if (fallback) return fallback;
  } catch {} // A browser may revoke cache access while the worker still controls the page.
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range') || request.headers.has('authorization')) return;
  if (request.mode === 'navigate') {
    const documentURL = request.url.split('#', 1)[0];
    // Never mix a network index from an incomplete deployment with cached JS.
    if (documentURL === scope || documentURL === index) event.respondWith(fromRelease(request, index));
    return;
  }
  const url = request.url;
  if (url === index || !url.startsWith(scope)) return;
  // The active inventory and the preceding version's static URL forms only.
  // Exact Cache matches include query strings. No runtime requests are stored.
  if (urls.has(url) || /^(?:(?:assets|_expo\/static)\/[\w@./%-]+\.(?:js|css|ttf|otf|woff2?|png|jpe?g|gif|svg|avif|webp|ico)|icon-(?:192|512)\.png|manifest\.webmanifest|favicon\.ico)(?:\?v=[\da-f]{20})?$/.test(url.slice(scope.length))) {
    event.respondWith(fromRelease(request, url));
  }
});
