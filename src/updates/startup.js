// Use the saved appearance before the first paint. The app takes over later.
try {
  const look = localStorage.getItem('awtad.theme');
  if (look === 'light' || look === 'dark') document.documentElement.style.colorScheme = look;
} catch {}

// The packager leaves the Metro entry inert. Start it once, preserving SRI,
// only after deciding whether a newly activated worker can serve this opening.
const entry = document.querySelector('script[type="application/x-awtad-entry"]');
function launch() {
  const script = document.createElement('script');
  script.integrity = entry.integrity;
  script.src = entry.src;
  entry.replaceWith(script);
}

let workers;
try { if (window.isSecureContext) workers = navigator.serviceWorker; } catch {}
if (!workers) {
  window.awtadUpdates = { version, phase: 'unsupported', mounted() {} };
  launch();
  return;
}
const scope = new URL('./', location.href).href;
const script = new URL('awtad-sw.js', scope).href;
const app = window.awtadUpdates = { version, phase: 'checking', check, mounted };
let healthy = false;
let checking = false;
let notice;

function emit(phase) {
  app.phase = phase;
  window.dispatchEvent(new Event('awtad-update'));
}

function ask(worker, action) {
  return new Promise((resolve, reject) => {
    if (worker?.scriptURL !== script) return reject();
    const channel = new MessageChannel();
    const timer = setTimeout(() => { close(); reject(); }, 4000);
    function close() {
      clearTimeout(timer);
      channel.port1.close();
    }
    channel.port1.onmessage = ({ data }) => {
      close();
      if (!data?.version) return reject();
      if (worker === workers.controller && data.version === version && data.appliedAt) app.appliedAt = data.appliedAt;
      resolve(data);
    };
    try {
      worker.postMessage({ type: 'awtad-update', action, version }, [channel.port2]);
    } catch (error) {
      close();
      reject(error);
    }
  });
}

async function refresh(worker) {
  const result = await ask(worker, healthy ? 'mounted' : 'status');
  return result.recovered ? 'recovered' : result.version === version ? 'current' : 'ready';
}

function refreshController(keepCurrent) {
  const worker = workers.controller;
  refresh(worker).then(phase => {
    // Another tab may have replaced this controller while it was replying.
    if (!checking && worker === workers.controller) emit(keepCurrent && phase === 'current' ? app.phase : phase);
  }).catch(() => {});
}

async function install(attempt) {
  const existing = await workers.getRegistration(scope);
  if (checking !== attempt) return;
  let registration;
  if (existing?.scope === scope) {
    if ([existing.active, existing.waiting, existing.installing].some(item => item && item.scriptURL !== script)) {
      return { phase: 'unsupported' };
    }
    registration = existing;
    if (!existing.installing && !existing.waiting) await registration.update();
  } else {
    registration = await workers.register(script, { scope, updateViaCache: 'none' });
  }
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker || checking !== attempt) return { phase: 'failed' };
  if (worker.state !== 'activated') {
    emit('downloading');
    await new Promise((resolve, reject) => {
      function changed() {
        if (worker.state === 'activated') resolve();
        else if (worker.state === 'redundant') reject();
      }
      attempt.stopWaiting = () => worker.removeEventListener('statechange', changed);
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  return { phase: await refresh(worker), worker };
}

async function check() {
  if (checking) return;
  const attempt = checking = {};
  emit('checking');
  let phase, worker, timer;
  try {
    if (!navigator.onLine) throw Error();
    ({ phase, worker } = await Promise.race([install(attempt), new Promise((_, reject) => { timer = setTimeout(reject, 45000); })]));
  } catch (error) {
    phase = !navigator.onLine ? 'offline' : error?.name === 'QuotaExceededError' ? 'storage' : 'failed';
    try {
      const local = await refresh(workers.controller);
      if (local === 'recovered' || local === 'ready') phase = local;
    } catch {}
  } finally {
    clearTimeout(timer);
    attempt.stopWaiting?.();
    checking = false;
    app.checkedAt = Date.now();
    if (phase === 'unsupported') delete app.check;
    emit(phase);
    if (attempt.changed && worker !== workers.controller) refreshController(!worker);
  }
  // A failed check may still report a local pending update. Only a successful
  // check with the newly activated controller can switch the startup document.
  return phase === 'ready' && !!worker && worker === workers.controller;
}

function mounted() {
  if (healthy) return;
  healthy = true;
  clearTimeout(timeout);
  window.removeEventListener('error', onError, true);
  notice?.remove();
  // A previous controller may already be active when the page opens offline.
  refreshController(true);
}

function failed(crash) {
  if (healthy || notice) return;
  notice = document.createElement('div');
  notice.setAttribute('role', 'alert');
  notice.style.cssText = 'padding:24px;text-align:center;background:#fff4dc;color:#152e29;font:18px/1.6 sans-serif';
  notice.textContent = 'تعذّر فتح التطبيق. · The app could not start.';
  const retry = document.createElement('button');
  retry.style.cssText = 'display:block;margin:16px auto;padding:12px;min-height:48px;font:inherit';
  retry.textContent = 'إعادة المحاولة · Try again';
  const recover = () => ask(workers.controller, 'reject').catch(() => null);
  // A slow device alone must never invalidate an update. A definite startup
  // error can be quarantined immediately. Recovery needs an explicit click.
  const result = crash ? recover() : undefined;
  result?.then(data => {
    if (data?.recovered) retry.textContent = 'فتح النسخة السابقة · Open previous version';
  });
  retry.onclick = async () => {
    retry.disabled = true;
    // The worker may have gained control since the first failed request.
    const reply = await result;
    if (!reply && !healthy) await recover();
    if (!healthy) location.reload();
  };
  notice.append(retry);
  document.body.prepend(notice);
}
function onError(event) {
  const source = entry.src;
  if (source && (event.filename === source || event.target?.src === source)) failed(true);
}
window.addEventListener('error', onError, true);
const timeout = setTimeout(() => failed(false), 30000);
workers.addEventListener?.('controllerchange', () => {
  if (checking) checking.changed = true;
  else refreshController(false);
});

// The guard is per tab and installation. Consume it on the next load even if
// an old document is returned again, so a stale host can never trap this tab.
const switched = 'awtad-opening:' + scope;
function canSwitch() {
  try {
    if (sessionStorage.getItem(switched)) {
      sessionStorage.removeItem(switched);
      return false;
    }
  } catch { return false; }
  const page = location.href.split('#', 1)[0];
  return navigator.onLine && workers.controller?.scriptURL === script &&
    (page === scope || page === scope + 'index.html');
}

async function openApp() {
  const wait = canSwitch();
  const update = check();
  if (wait) {
    const loading = document.createElement('div');
    loading.setAttribute('role', 'status');
    loading.style.cssText = 'flex:1;display:grid;place-items:center;background:#0d3b34;color:white;font:18px/1.6 sans-serif';
    loading.textContent = 'جارٍ فتح أوتاد… · Opening Awtad…';
    document.getElementById('root').append(loading);
    const deadline = performance.now() + 2000;
    let timer;
    const ready = await Promise.race([update, new Promise(resolve => { timer = setTimeout(resolve, 2000); })]);
    clearTimeout(timer);
    if (ready && performance.now() <= deadline) {
      try {
        sessionStorage.setItem(switched, version);
        location.reload();
        return;
      } catch {} // If storage or navigation is blocked, keep this release usable.
    }
    loading.remove();
  }
  // A late download, a manual check or an activation from another tab can
  // update Settings, but none can restart an interactive application.
  launch();
}
openApp();
