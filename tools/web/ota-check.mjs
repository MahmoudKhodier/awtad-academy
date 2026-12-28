// Local fixture only. Exercise real service worker installation, activation,
// invalid bytes and a validly packaged script that crashes before React mounts.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join } from 'node:path'
import { packageWeb } from './package.mjs'
import { openBrowser, root } from './harness.mjs'

const home = join(root, '.work/web-release/otatest')
mkdirSync(home, {recursive:true})
const fixtures = mkdtempDisposableSync(join(home, 'rollout-'))
function release(label, crash = false) {
  const dir = join(fixtures.path, label, 'dist')
  const entry = '_expo/static/js/web/index-' + label.repeat(32) + '.js'
  mkdirSync(dirname(join(dir, entry)), {recursive:true})
  writeFileSync(join(dir, 'metadata.json'), '{"bundler":"metro"}')
  writeFileSync(join(dir, 'favicon.ico'), 'ico')
  writeFileSync(join(dir, 'index.html'), '<!DOCTYPE html><html><head><meta charset="utf-8"><title>أكاديمية أوتاد</title>' +
    '</head><body><div id="root"></div><script src="/' + entry + '" defer></script></body></html>')
  writeFileSync(join(dir, entry), crash ? 'throw Error("fixture crash")' :
    'document.title="' + label + '";sessionStorage.runs=(sessionStorage.runs||"")+document.title;' +
    'document.querySelector("#root").innerHTML="<input>";window.awtadUpdates.mounted()')
  const {release, hashes} = packageWeb(dir)
  const files = new Map([...Object.keys(hashes).map(path => path.slice(2)), 'awtad-sw.js']
    .map(path => [path, readFileSync(join(dir, path.split('?')[0]))]))
  return {files, release, entry}
}

const a = release('a'), b = release('b'), mixed = release('c'), broken = release('d', true), fixed = release('e')
const fast = release('f'), slow = release('0'), unblock = Promise.withResolvers()
for (const key of mixed.files.keys()) {
  if (key.startsWith(mixed.entry)) mixed.files.set(key, Buffer.from('throw Error("corrupt bytes")'))
}
let served = a
const folder = '/reports/academy/'
const types = {'.js':'text/javascript', '.html':'text/html', '.webmanifest':'application/manifest+json', '.png':'image/png'}
const server = createServer(async (req, res) => {
  const path = req.url.startsWith(folder) ? req.url.slice(folder.length) || 'index.html' : ''
  const bytes = served.files.get(path)
  if (path.startsWith(slow.entry)) await unblock.promise
  res.writeHead(bytes ? 200 : 404, {
    'content-type':types[extname(path.split('?')[0])] || 'image/x-icon', 'cache-control':'no-store',
  })
  res.end(bytes)
})
let browser
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const scope = 'http://127.0.0.1:' + server.address().port + folder
  browser = await openBrowser()
  const context = await browser.newContext({serviceWorkers:'allow'})
  const page = await context.newPage()
  const errors = []
  let navigations = 0
  page.on('pageerror', error => errors.push(error.message))
  page.on('framenavigated', () => navigations++)
  page.setDefaultTimeout(12000)
  async function phase(expected) {
    await page.waitForFunction(name => window.awtadUpdates?.phase === name, expected).catch(async () => {
      const actual = await page.evaluate(() => window.awtadUpdates?.phase)
      throw Error('Expected ' + expected + ', got ' + actual + ' (' + errors.join(', ') + ')')
    })
  }
  async function verify(label, expected, build) {
    await phase(expected)
    await page.waitForFunction(label => document.title === label, label)
    assert.equal(await page.evaluate(() => window.awtadUpdates.version), build.release)
  }
  await page.goto(scope + 'index.html#today')
  await verify('a', 'current', a)
  await page.waitForFunction(() => window.awtadUpdates.appliedAt)
  const other = await context.newPage()
  await other.goto(scope)
  await other.waitForFunction(() => window.awtadUpdates?.phase === 'current')
  await other.locator('input').fill('second tab')
  await page.locator('input').fill('unfinished edit')
  await page.evaluate(() => localStorage.setItem('progress', 'saved'))
  served = b
  await page.evaluate(() => window.awtadUpdates.check())
  await verify('a', 'ready', a)
  assert.equal(await page.locator('input').inputValue(), 'unfinished edit')
  await other.waitForFunction(() => window.awtadUpdates?.phase === 'ready')
  assert.equal(await other.locator('input').inputValue(), 'second tab')
  assert.equal(await other.title(), 'a')
  await other.close()
  assert.equal(navigations, 1)
  await context.setOffline(true)
  await page.reload()
  await verify('b', 'offline', b)
  assert.equal(await page.evaluate(() => localStorage.getItem('progress')), 'saved')
  console.log('A → B, no mid-edit reload, cold offline navigation and saved progress passed')

  await context.setOffline(false)
  served = mixed
  await page.evaluate(() => window.awtadUpdates.check())
  await verify('b', 'failed', b)
  await context.setOffline(true)
  await page.reload()
  await verify('b', 'offline', b)
  console.log('Stale script rejected before activation, offline B still works')

  served = broken
  await context.setOffline(false)
  await page.reload({waitUntil:'commit'}) // boot check and switch without pressing the Settings button
  const previous = page.getByRole('button', { name:/Open previous version/ })
  await previous.waitFor()
  await context.setOffline(true)
  const before = navigations
  await previous.click()
  await verify('b', 'recovered', b)
  assert.equal(navigations, before + 1)
  await context.setOffline(false)
  await page.reload()
  await verify('b', 'recovered', b)
  assert.equal(await page.evaluate(() => localStorage.getItem('progress')), 'saved')
  console.log('A startup crash offers the previous release offline and stays quarantined online')

  served = fixed
  await page.evaluate(() => window.awtadUpdates.check())
  await verify('b', 'ready', b)
  await page.reload()
  await verify('e', 'current', fixed)
  await page.waitForFunction(() => window.awtadUpdates.appliedAt)
  assert.equal(await page.evaluate(async () => (await caches.keys()).length), 2)
  console.log('New fixed release applied, one working backup retained')

  const runs = await page.evaluate(() => sessionStorage.runs)
  const beforeOpen = navigations
  served = fast
  await page.reload({waitUntil:'commit'})
  await verify('f', 'current', fast)
  await page.waitForFunction(() => window.awtadUpdates.appliedAt)
  assert.equal(await page.evaluate(() => sessionStorage.runs), runs + 'f')
  assert.equal(page.url(), scope + 'index.html#today')
  assert.equal(navigations, beforeOpen + 2, 'One opening and one automatic switch expected')
  console.log('The first opening runs only the newly activated release and preserves the installed route')

  const beforeSlow = navigations
  served = slow
  await page.goto(scope + '#learning')
  await page.locator('input').fill('started while downloading', {timeout:6000})
  assert.equal(await page.title(), 'f')
  unblock.resolve()
  await verify('f', 'ready', fast)
  assert.equal(await page.locator('input').inputValue(), 'started while downloading')
  assert.equal(navigations, beforeSlow + 1)
  await context.setOffline(true)
  await page.reload()
  await verify('0', 'offline', slow)
  assert.equal(page.url(), scope + '#learning')
  assert.deepEqual(errors, ['fixture crash'])
  console.log('A late update leaves the active edit intact and runs on the next offline opening')
} finally {
  unblock.resolve()
  await browser?.close()
  server.closeAllConnections()
  server.close()
  fixtures.remove()
}
