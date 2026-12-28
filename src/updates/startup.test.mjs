import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'

const startup = readFileSync(new URL('./startup.js', import.meta.url), 'utf8')
const scope = 'https://school.invalid/reports/awtad/'
const settle = () => new Promise(resolve => setImmediate(resolve))

// Execute the same bootstrap the packager inlines. The fixture controls the
// worker response and the clock independently, without a browser or a server.
function open({path='index.html#today', online=true, controlled=true, secure=true,
  storage=new Map(), update=async () => {}, blocked=false, foreign=false,
  autoMount=true, respond=(_, port) => port.postMessage({version:'new'}), otherScript} = {}) {
  const window = Object.assign(new EventTarget(), {isSecureContext:secure})
  const timers = new Set()
  let now = 0
  const calls = {launches:[], reloads:[], checks:0}
  const notices = []
  const entry = {
    src:scope + 'bundle.js?v=old', integrity:'sha256-old',
    replaceWith(script) {
      calls.launches.push([script.src, script.integrity])
      if (autoMount) window.awtadUpdates.mounted()
    },
  }
  const active = {
    scriptURL: scope + (foreign ? 'another.js' : 'awtad-sw.js'), state:'activated',
    postMessage(message, [port]) { respond(message, port) },
  }
  const registration = {scope, active, async update() { calls.checks++; await update() }}
  const workers = Object.assign(new EventTarget(), {
    controller:controlled ? active : null,
    getRegistration:async () => controlled ? registration : undefined,
    register:async () => registration,
  })
  const location = {href:scope + path, reload:() => calls.reloads.push(location.href)}
  runInNewContext('((version) => {\n' + startup + '\n})("old")', {
    window, location, navigator:{onLine:online, serviceWorker:workers}, URL, Event,
    document:{
      querySelector:selector => selector === 'script[src]' && otherScript || entry,
      body:{prepend:notice => notices.push(notice)}, getElementById:() => ({append() {}}),
      createElement:() => ({style:{},setAttribute() {},remove() { this.removed = true },
        append(button) { this.button = button }}),
    },
    sessionStorage:{
      getItem:key => storage.get(key), removeItem:key => storage.delete(key),
      setItem(key, value) {
        if (blocked) throw Error('Storage unavailable')
        storage.set(key, value)
      },
    },
    MessageChannel:class {
      port1 = {close() {}}
      port2 = {postMessage:data => this.port1.onmessage({data})}
    },
    performance:{now:() => now},
    setTimeout(callback, delay) {
      const item = {callback, at:now + delay}
      timers.add(item)
      return item
    },
    clearTimeout:item => timers.delete(item),
  })
  function advance(ms) {
    now += ms
    for (const item of timers) if (item.at <= now) {
      timers.delete(item)
      item.callback()
    }
  }
  function crash(filename = entry.src) {
    window.dispatchEvent(Object.assign(new Event('error'), {filename}))
  }
  return {calls, app:window.awtadUpdates, advance, workers, registration, notices, crash}
}

test('an installed opening switches once before running Metro, even if the host serves a stale page again', async () => {
  const storage = new Map()
  const first = open({storage})
  await settle()
  assert.deepEqual(first.calls, {launches:[], reloads:[scope+'index.html#today'], checks:1})
  assert.equal(storage.size, 1)
  const stale = open({storage})
  await settle()
  assert.deepEqual(stale.calls.reloads, [])
  assert.deepEqual(stale.calls.launches, [[scope+'bundle.js?v=old', 'sha256-old']])
  assert.equal(storage.size, 0)
  assert.equal(stale.app.phase, 'ready')
})

test('a download exceeding two seconds cannot restart an active page, even on another activation or manual check', async () => {
  const pending = Promise.withResolvers()
  const {advance, calls, app, workers} = open({path:'#learning', update:() => pending.promise})
  advance(1999)
  await settle()
  assert.deepEqual(calls.launches, [])
  advance(1)
  await settle()
  assert.equal(calls.launches.length, 1)
  pending.resolve()
  await settle()
  assert.equal(app.phase, 'ready')
  workers.dispatchEvent(new Event('controllerchange'))
  await settle()
  await app.check()
  assert.equal(calls.checks, 2)
  assert.equal(calls.launches.length, 1)
  assert.deepEqual(calls.reloads, [])
})

test('offline, first-load, unsupported and noncanonical page URLs launch immediately', async () => {
  for (const options of [{online:false}, {controlled:false}, {secure:false}, {path:'index.html?preview=1'}, {foreign:true}]) {
    const {calls} = open(options)
    assert.equal(calls.launches.length, 1)
    await settle()
    assert.deepEqual(calls.reloads, [])
    if (options.online === false || options.foreign || options.secure === false) assert.equal(calls.checks, 0)
  }
})

test('a failed update check or a blocked reload guard always leaves the current release usable', async () => {
  for (const options of [{blocked:true}, {update:async () => { throw Error('Network unavailable') }}]) {
    const {calls} = open(options)
    await settle()
    assert.equal(calls.launches.length, 1)
    assert.deepEqual(calls.reloads, [])
  }
})

test('a mounted local copy preserves offline and failed check details until a successful retry', async () => {
  for (const [phase, options] of [
    ['offline', {online:false}],
    ['storage', {update:async () => { throw new DOMException('Private detail', 'QuotaExceededError') }}],
    ['failed', {update:async () => { throw Error('Private detail') }}],
  ]) {
    const {app, registration, calls} = open({...options,
      respond:(_, port) => port.postMessage({version:'old', appliedAt:1700000000000})})
    await settle()
    assert.equal(app.phase, phase)
    assert.equal(app.appliedAt, 1700000000000)
    assert.equal(calls.launches.length, 1)
    assert.equal(calls.checks, phase === 'offline' ? 0 : 1)
    assert.doesNotMatch(JSON.stringify(app), /Private detail/)
    if (phase !== 'offline') {
      registration.update = async () => {}
      await app.check()
      assert.equal(app.phase, 'current')
    }
    assert.deepEqual(calls.reloads, [])
  }
})

test('a controller changing during a check supersedes the old reply without restarting an edit', async () => {
  let waiting
  const {workers, calls, app, registration} = open({respond:(_, port) => port.postMessage({version:'old'})})
  await settle()
  assert.equal(app.phase, 'current')
  registration.active.postMessage = (_, [port]) => { waiting = port }
  const result = app.check()
  await settle()
  workers.controller = {...registration.active, postMessage:(_, [port]) => port.postMessage({version:'new'})}
  workers.dispatchEvent(new Event('controllerchange'))
  waiting.postMessage({version:'old'})
  await result
  await settle()
  assert.equal(app.phase, 'ready')
  assert.equal(calls.launches.length, 1)
  assert.deepEqual(calls.reloads, [])
})

test('an obsolete controller cannot overwrite a newer status when its reply arrives last', async () => {
  const {workers, app} = open({respond:(_, port) => port.postMessage({version:'old'})})
  await settle()
  let delayed
  workers.controller = {...workers.controller, postMessage:(_, [port]) => { delayed = port }}
  workers.dispatchEvent(new Event('controllerchange'))
  workers.controller = {...workers.controller, postMessage:(_, [port]) => port.postMessage({version:'new'})}
  workers.dispatchEvent(new Event('controllerchange'))
  await settle()
  assert.equal(app.phase, 'ready')
  delayed.postMessage({version:'old', appliedAt:123})
  await settle()
  assert.equal(app.phase, 'ready')
  assert.equal(app.appliedAt, undefined)
})

test('a script preceding the entry cannot trigger quarantine or hide an actual entry crash', async () => {
  const otherScript = {src:scope+'metrics.js'}
  const actions = []
  const {notices, crash, calls} = open({otherScript, autoMount:false, respond:({action}, port) => {
    actions.push(action)
    port.postMessage(action === 'reject' ? {version:'previous', recovered:true} : {version:'old'})
  }})
  await settle()
  crash(otherScript.src)
  assert.equal(notices.length, 0)
  crash()
  await settle()
  assert.deepEqual(actions, ['status','reject'])
  assert.match(notices[0].button.textContent, /Open previous version/)
  assert.deepEqual(calls.reloads, [])
  await notices[0].button.onclick()
  assert.equal(calls.reloads.length, 1)
})

test('a slow mount clears the startup alert without rejecting a working release', async () => {
  const actions = []
  const {notices, advance, app, calls} = open({autoMount:false, respond:({action}, port) => {
    actions.push(action)
    port.postMessage({version:'old'})
  }})
  await settle()
  advance(30000)
  assert.equal(notices.length, 1)
  app.mounted()
  await settle()
  assert.equal(notices[0].removed, true)
  assert.deepEqual(actions, ['status','mounted'])
  assert.deepEqual(calls.reloads, [])
})

test('retry can recover when the worker gained control after the startup crash', async () => {
  let rejections = 0
  const {notices, crash, calls, workers, registration} = open({autoMount:false, controlled:false,
    respond:({action}, port) => {
      if (action === 'reject') rejections++
      port.postMessage({version:'old'})
    }})
  crash()
  await settle()
  assert.equal(rejections, 0)
  workers.controller = registration.active
  workers.dispatchEvent(new Event('controllerchange'))
  await notices[0].button.onclick()
  assert.equal(rejections, 1)
  assert.equal(calls.reloads.length, 1)
})

test('a stalled install releases the listener, permits retry and still reports a late activation', async () => {
  const {app, registration, workers, advance, calls} = open({respond:(_, port) => port.postMessage({version:'old'})})
  const candidate = registration.installing = Object.assign(new EventTarget(), {
    state:'installing', scriptURL:registration.active.scriptURL,
    postMessage:(_, [port]) => port.postMessage({version:'new'}),
  })
  await settle()
  assert.equal(app.phase, 'downloading')
  advance(2000)
  await settle()
  assert.equal(calls.launches.length, 1)
  advance(43000)
  await settle()
  assert.equal(app.phase, 'failed')
  assert.equal(getEventListeners(candidate, 'statechange').length, 0)
  delete registration.installing
  await app.check()
  assert.equal(app.phase, 'current')
  candidate.state = 'activated'
  workers.controller = candidate
  workers.dispatchEvent(new Event('controllerchange'))
  await settle()
  assert.equal(app.phase, 'ready')
  assert.deepEqual(calls.reloads, [])
})
