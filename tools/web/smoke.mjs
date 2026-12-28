// Serverless smoke test. Intercept every request before navigating and disable DNS.
// Playwright cannot route the initial browser fetch of a service worker reliably,
// so exercise its handlers in the page using native Request, fetch and CacheStorage.
import assert from 'node:assert/strict';
import { openBrowser } from './harness.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const work = fileURLToPath(new URL('../../.work/web-release/', import.meta.url));
const dist = resolve(work, process.argv[2] || 'dist');
assert.ok(dist.startsWith(work) && dist.endsWith(sep + 'dist'), 'Use an isolated web-release export');
const worker = readFileSync(join(dist, 'awtad-sw.js'), 'utf8');
const base = new URL('https://awtad.invalid/reports/اختبار 1/nested/').href;
const browser = await openBrowser();
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true });
  const errors = [];
  const loaded = new Set();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = route.request().url();
    const path = decodeURIComponent(new URL(url).pathname.slice(new URL(base).pathname.length));
    const file = resolve(dist, path || 'index.html');
    if (!url.startsWith(base) || !file.startsWith(dist + sep) || !existsSync(file)) {
      errors.push('Unexpected request ' + url);
      return route.abort();
    }
    loaded.add(path);
    await route.fulfill({ path: file });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: async scope => location.hash === '#existing'
          ? { scope, active: { scriptURL: scope + 'other.js' } } : undefined,
        register: async (script, options) => { window.registrationCall = { script, ...options }; },
      },
    });
  });
  await page.goto(base + 'index.html');
  await page.waitForFunction(() => document.querySelector('#root')?.textContent.trim(), null, { timeout: 20000 });
  // The installed shell has its own title before the client names the active route.
  assert.ok(readFileSync(join(dist, 'index.html'), 'utf8').includes('<title>أكاديمية أوتاد</title>'));
  await page.waitForFunction(() => document.title === 'اليوم · أوتاد', null, { timeout: 10000 });
  assert.equal(await page.title(), 'اليوم · أوتاد');
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);
  assert.equal(manifest.manifest.scope, base);
  assert.equal(manifest.manifest.startUrl, base + 'index.html');
  assert.equal(manifest.manifest.id, base + 'index.html');
  assert.ok(manifest.manifest.icons.every(icon => icon.url.startsWith(base)));
  assert.deepEqual(await page.evaluate(() => window.registrationCall), {
    script: base + 'awtad-sw.js', scope: base, updateViaCache: 'none',
  });
  assert.ok([...loaded].some(name => name.startsWith('assets/')), 'No Metro assets loaded');
  console.log('Rendered mobile page and loaded', [...loaded].join(', '));

  const result = await page.evaluate(async source => {
    const scope = new URL('./', location.href).href;
    const prefix = 'awtad-web:' + encodeURIComponent(scope) + ':';
    const other = 'awtad-web:' + encodeURIComponent(scope + 'another/') + ':old';
    await caches.open(other);
    await caches.open(prefix + 'old');
    const handlers = {};
    let skipped = false, claimed = false;
    const fakeWorker = {
      registration: { scope }, clients: { claim: async () => { claimed = true; } },
      skipWaiting: async () => { skipped = true; },
      addEventListener: (name, handler) => { handlers[name] = handler; },
    };
    let online = true;
    const network = () => online ? Promise.resolve(new Response('fresh')) : Promise.reject(new TypeError('offline'));
    new Function('self', 'fetch', source)(fakeWorker, network);
    const dispatch = (type, request) => {
      let result;
      const receive = promise => { result = promise; };
      handlers[type]({ request, waitUntil: receive, respondWith: receive });
      return result;
    };
    await dispatch('install');
    await dispatch('activate');
    const names = await caches.keys();
    const cache = await caches.open(names.find(name => name.startsWith(prefix)));
    const keys = (await cache.keys()).map(request => request.url);
    const get = (url, overrides = {}) => dispatch('fetch', {
      url, mode: 'same-origin', method: 'GET', headers: new Headers(), ...overrides,
    });
    const entry = scope + 'index.html';
    const navigation = { mode: 'navigate' };
    const fresh = await (await get(entry, navigation)).text();
    online = false;
    const offline = await (await get(scope, navigation)).text();
    for (const target of [entry + '#today', entry + '#learning', scope + '#program/online']) {
      if ((await (await get(target, navigation)).text()) !== offline) throw new Error('Offline route missed ' + target);
    }
    const script = document.querySelector('script[src]').src;
    const ignores = ['api/students', 'private.json', 'assets/lesson.mp3', 'index.html?student=1',
      'other/index.html', 'https://elsewhere.invalid/data'].every(url => !get(new URL(url, scope).href))
      && !get(script + '&user=2') && !get(script, { method: 'POST' })
      && !get(script, { headers: new Headers({ Range: 'bytes=0-10' }) })
      && !get(script, { headers: new Headers({ Authorization: 'demo' }) })
      && !get(scope + 'other/index.html', navigation)
      && !get(entry + '?private=1#today', navigation) && !get(scope + 'other/#learning', navigation);
    for (const url of keys) {
      if (url !== entry && !(await get(url))?.ok) throw new Error('No offline match for ' + url);
    }
    // Simulate a new release whose first response still has the old bytes.
    const validInstall = skipped && claimed;
    skipped = false;
    const corrupt = source.replace(/const RELEASE = "[^"]+"/, 'const RELEASE = "bad"')
      .replace(/sha256-[\w+/]+=*/, 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    new Function('self', 'fetch', corrupt)(fakeWorker, network);
    let rejected = false;
    try { await dispatch('install'); } catch { rejected = true; }
    if (!rejected || skipped || !(await cache.match(entry))) throw new Error('Accepted a mixed release');
    return {
      validInstall, isolated: names.includes(other) && !names.includes(prefix + 'old'),
      ignores, sameShell: fresh === offline, offline: offline.includes('<title>أكاديمية أوتاد</title>'),
      script: keys.includes(script), count: keys.length,
    };
  }, worker);
  const { count, ...checks } = result;
  assert.deepEqual(checks, { validInstall: true, isolated: true, ignores: true, sameShell: true, offline: true, script: true });
  await page.goto(base + '#existing');
  assert.equal(await page.evaluate(() => window.registrationCall), undefined);
  assert.deepEqual(errors, []);
  console.log('Passed offline shell,', count, 'integrity-checked files, scope isolation and request exclusions.');
} finally {
  await browser.close();
}
