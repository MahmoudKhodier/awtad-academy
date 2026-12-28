import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'

const code = readFileSync(new URL('./worker.js', import.meta.url), 'utf8')
const scope = 'https://school.invalid/reports/awtad/'
const prefix = 'awtad-web:' + encodeURIComponent(scope) + ':'
const index = scope + 'index.html'
const marker = scope + '.awtad-mounted'
const asset = scope + '_expo/static/js/web/index-b.js'

// Exercise the real worker with isolated CacheStorage, lifecycle events and
// controllable writes. No network, browser or exported app is involved.
function worker({blocked=false, beforeMarker, interrupted=false} = {}) {
  const handlers = {}
  const stores = new Map()
  const calls = {claims:0, skips:0, network:[]}
  function seed(release, mounted) {
    const contents = new Map([[index, release], [asset.replace('index-b', 'index-'+release), 'js-'+release]])
    if (mounted) contents.set(marker, '1700000000000')
    stores.set(prefix+release, contents)
  }
  const caches = {
    async keys() { return [...stores.keys()] },
    async delete(name) { return stores.delete(name) },
    async match(url, {cacheName}) {
      if (blocked) throw new DOMException('Storage unavailable', 'SecurityError')
      const value = stores.get(cacheName)?.get(url)
      if (value !== undefined) return new Response(value)
    },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map())
      const contents = stores.get(name)
      return {
        match:url => caches.match(url, {cacheName:name}),
        async put(url, response) {
          await beforeMarker?.()
          contents.set(url, await response.text())
        },
        async addAll(requests) {
          assert.equal(requests.length, 2)
          assert.ok(requests.every(request => request.integrity && request.credentials === 'omit'
            && request.mode === 'same-origin' && request.redirect === 'error' && request.cache === 'reload'))
          if (interrupted) throw Error('Interrupted download')
          for (const request of requests) contents.set(request.url, request.url === index ? 'b' : 'js-b')
        },
      }
    },
  }
  runInNewContext(code, {
    RELEASE:'b', FILES:{'./index.html':'sha256-page', './_expo/static/js/web/index-b.js':'sha256-js'},
    URL, Request, Response, caches,
    self:{
      registration:{scope}, addEventListener(type, handler) { handlers[type] = handler },
      async skipWaiting() { calls.skips++ }, clients:{async claim() { calls.claims++ }},
    },
    async fetch(request) { calls.network.push(request.url); return new Response('network') },
  })
  async function dispatch(type, event={}) {
    let done
    handlers[type]({...event, waitUntil:promise => { done = promise }})
    await done
  }
  async function message(action, version='b', url=scope) {
    let reply
    await dispatch('message', {data:{type:'awtad-update', action, version}, source:{url},
      ports:[{postMessage(data) { reply = data }}]})
    return reply
  }
  async function read(url, mode='navigate', headers={}) {
    let response
    handlers.fetch({request:{method:'GET', url, mode, headers:new Headers(headers)},
      respondWith(promise) { response = promise }})
    return (await response)?.text()
  }
  return {stores, calls, seed, dispatch, message, read}
}

test('interrupted installation leaves the mounted release and other applications intact', async () => {
  const {stores, calls, seed, dispatch} = worker({interrupted:true})
  seed('a', true)
  stores.set('another-app', new Map())
  await assert.rejects(dispatch('install'), /Interrupted download/)
  assert.deepEqual([...stores.keys()], [prefix+'a', 'another-app'])
  assert.equal(calls.skips, 0)
  assert.equal(calls.claims, 0)
})

test('activation keeps one mounted backup and a rejected candidate stays quarantined', async () => {
  const {stores, calls, seed, dispatch, message, read} = worker()
  stores.set('another-app', new Map())
  seed('older', true)
  seed('a', true)
  seed('untried', false)
  await dispatch('install')
  await dispatch('activate')
  assert.deepEqual([...stores.keys()], ['another-app', prefix+'a', prefix+'b'])
  assert.equal(calls.skips, 1)
  assert.equal(calls.claims, 1)
  assert.equal(await read(index), 'b')
  assert.equal(await read(asset.replace('index-b', 'index-a'), 'cors'), 'js-a')
  assert.equal((await message('reject','a')).version, 'b')
  assert.equal(await message('reject','b',index+'?preview=1'), undefined)
  assert.equal((await message('reject','b',index+'#today')).recovered, true)
  assert.equal((await message('status')).version, 'a')
  assert.equal(await read(scope), 'a')
  assert.equal(await read(index+'#today'), 'a')
  assert.deepEqual(calls.network, [])
})

test('a concurrent crash cannot discard a release already being marked healthy by another tab', async () => {
  const writing = Promise.withResolvers(), finish = Promise.withResolvers()
  const {seed, message, read} = worker({beforeMarker() { writing.resolve(); return finish.promise }})
  seed('a', true)
  seed('b', false)
  const mounted = message('mounted')
  await writing.promise
  const crash = message('reject')
  await new Promise(resolve => setImmediate(resolve))
  finish.resolve()
  await mounted
  assert.equal((await crash).recovered, false)
  assert.equal(await read(scope), 'b')
  assert.ok((await message('status')).appliedAt > 0)
})

test('a failed marker write does not block later messages or delete the only available release', async () => {
  let writes = 0
  const {seed, message, read} = worker({beforeMarker() {
    if (!writes++) throw new DOMException('Private detail', 'QuotaExceededError')
  }})
  seed('b', false)
  const failed = await message('mounted')
  assert.equal(failed.error, true)
  assert.doesNotMatch(JSON.stringify(failed), /Private detail/)
  assert.equal((await message('reject')).recovered, false)
  const saved = await message('mounted')
  assert.ok(saved.appliedAt > 0)
  assert.equal((await message('mounted')).appliedAt, saved.appliedAt)
  assert.equal(writes, 2)
  assert.equal(await read(scope), 'b')
})

test('blocked cache access allows an online launch while private and noncanonical requests stay untouched', async () => {
  const {calls, read} = worker({blocked:true})
  assert.equal(await read(scope), 'network')
  assert.equal(await read(asset, 'cors'), 'network')
  assert.equal(await read(index+'?preview=1'), undefined)
  assert.equal(await read(scope+'api/me', 'cors'), undefined)
  assert.equal(await read(asset, 'cors', {authorization:'redacted'}), undefined)
  assert.equal(await read(asset, 'cors', {range:'bytes=0-1'}), undefined)
  assert.deepEqual(calls.network, [scope, asset])
})
