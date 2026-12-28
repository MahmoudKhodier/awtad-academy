// Verify what the local report host actually serves before a browser can use it.
import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { demoRelease, reportIndex } from './installed.mjs'

const root = join(import.meta.dirname, '../..')
const apk = 'Awtad-demo.apk'
const desktop = 'Awtad-PC.zip'
const hasDesktop = () => existsSync(join(root, 'artifacts/guide', desktop))
const integrity = bytes => 'sha256-' + hash('sha256', bytes, 'base64')

export function destinations(args) {
  const design = args[1] === '--design'
  const app = reportIndex(design ? [args[0], ...args.slice(2)] : args)
  const stem = app.slice(0, -'/index.html'.length)
  const guide = stem + '-guide/index.html'
  return {app, guide, decisions:stem + '-design/index.html', design, download:new URL(apk, guide).href}
}

export function checkApk(bytes, sidecar) {
  const digest = hash('sha256', bytes)
  assert.ok(bytes.length > 4 && bytes.readUInt32LE() === 0x04034b50, 'Missing APK header')
  assert.equal(sidecar.trim(), digest + '  ' + apk, 'Published Android checksum mismatch')
  return digest
}

export function designDirectory(app) {
  return reportIndex([app]).endsWith('-awtad-v2/index.html') ? '.ui-climb/v2/decide/site' : '.ui-climb/decide/site'
}

// crops.py emits one JSON array per line. Read the same local bytes we hash,
// independent of the rendered page, without executing the report's scripts.
export function reviewInventory(html) {
  function rows(name, key) {
    const declarations = [...html.matchAll(new RegExp('^const ' + name + ' = (.*);$', 'gm'))]
    assert.equal(declarations.length, 1, 'Expected one ' + name + ' declaration')
    const data = JSON.parse(declarations[0][1])
    assert.ok(Array.isArray(data) && (data.length || name === 'SKIP'), 'Invalid ' + name + ' inventory')
    const ids = data.map(row => row?.[key])
    assert.ok(ids.every(id => typeof id === 'string' && id.trim()) && new Set(ids).size === ids.length,
      'Missing or duplicate ' + name + ' ID')
    return data
  }
  // Cards and small changes are regrouped by screen and area at render time.
  const cards = rows('QUICK', 'id').map(card => card.id).sort()
  const small = rows('SKIP', 'key').filter(row => row.kind !== 'gone').map(row => row.key).sort()
  const choices = rows('CALLS', 'id').flatMap(({id, o}) => {
    assert.ok(Array.isArray(o) && o.length && o.every(label => typeof label === 'string' && label.trim()),
      'Invalid policy choices for ' + id)
    return o.map((label, i) => ({id, index:String(i), label}))
  })
  return {cards, small, choices}
}

async function inventory(targets) {
  const build = demoRelease(targets.app)
  const files = new Map(build.files).set(build.script, build.workerHash)
  function include(index, dir, path) {
    const bytes = readFileSync(join(root, dir, path))
    files.set(new URL(path, index).href, integrity(bytes))
    return bytes
  }
  include(targets.app, 'dist', 'metadata.json')
  for (const name of ['index.html', 'OFL.txt', apk, apk + '.sha256']) {
    include(targets.guide, 'artifacts/guide', name)
  }
  if (hasDesktop()) include(targets.guide, 'artifacts/guide', desktop)
  let review
  if (targets.design) {
    const dir = designDirectory(targets.app)
    review = reviewInventory(include(targets.decisions, dir, 'index.html').toString('utf8'))
    for (const folder of ['s', 'c', 'fonts']) {
      for (const file of readdirSync(join(root, dir, folder), {withFileTypes:true})) {
        const path = folder + '/' + file.name
        assert.ok(file.isFile() && /^(?:[sc]\/[\w-]+\.webp|fonts\/(?:\w+\.ttf|LICENSE_FONT\.txt))$/.test(path),
          'Unexpected design asset')
        include(targets.decisions, dir, path)
      }
    }
  }
  // Fetch each file once. Hold only verified web assets for Chromium. Do not
  // execute a changed script, follow a redirect, install or save a download.
  const web = new Map()
  let digest
  for (const [url, expected] of files) {
    const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(30000) })
    assert.ok(response.status === 200 && response.url === url && !response.headers.has('set-cookie') &&
      !response.headers.has('refresh'), 'Unexpected response for ' + url)
    const body = Buffer.from(await response.arrayBuffer())
    assert.equal(integrity(body), expected, 'File differs from the local build at ' + url)
    if (url === targets.download) {
      digest = checkApk(body, readFileSync(join(root, 'artifacts', apk + '.sha256'), 'utf8'))
    } else {
      web.set(url, {body, contentType:response.headers.get('content-type')})
    }
  }
  console.log('Verified', files.size, 'files for demo', build.release, 'APK SHA-256', digest)
  return { web, digest, review }
}

async function fits(page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(extra <= 1, 'Horizontal overflow of ' + extra + ' pixels')
}

async function tour(page, targets, digest) {
  await page.goto(targets.guide)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map(image => image.decode()))
  })
  const links = await page.locator('a').evaluateAll(anchors => anchors.map(a => a.href))
  for (const url of [targets.app + '#login', targets.decisions, targets.decisions + '#calls-sec',
    targets.download, targets.download + '.sha256']) assert.ok(links.includes(url), 'Missing ' + url)
  if (hasDesktop()) {
    assert.ok(links.includes(new URL(desktop, targets.guide).href))
    assert.equal(await page.locator('#desktop a[download]').count(), 1)
  }
  assert.equal(await page.locator('#android code').textContent(), digest)
  for (const choice of ['roles', 'family', 'office', 'teacher-role']) {
    await page.locator('label[for="' + choice + '"]').click()
    assert.ok(await page.locator('#' + choice).isChecked())
    assert.equal(await page.locator('article:visible').count(), 1)
    await fits(page)
  }
  await page.locator('a[href="#publish-tour"]').click()
  await page.locator('#publish-tour').waitFor({state:'visible'})
  assert.ok(await page.locator('#report-tour').evaluate(details => details.open))
  await page.evaluate(() => { for (const details of document.querySelectorAll('details')) details.open = true })
  await fits(page)
  await page.locator('.start').click()
  await page.waitForURL(targets.app + '#login')
  await page.getByRole('button', {name:/^الطالب ووليّ الأمر /}).click()
  await page.waitForURL(targets.app + '#today')
  await page.getByText('ورد اليوم', {exact:true}).first().waitFor()
  await page.getByRole('button', {name:'افتح المصحف', exact:true}).first().click()
  await page.waitForURL(targets.app + '#learning')
  await page.getByText('التفسير', {exact:true}).first().waitFor()
  await fits(page)
  await page.goBack()
  await page.getByText('ورد اليوم', {exact:true}).first().waitFor()
  await fits(page)
}

async function decisions(page, targets, review) {
  await page.goto(targets.decisions)
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager'
    await document.fonts.ready
    await Promise.all([...document.images].filter(i => i.hasAttribute('src')).map(img => img.decode()))
  })
  await fits(page)
  assert.equal(await page.locator('#guide').evaluate(a => a.href), targets.guide)
  const cards = page.locator('.card')
  const picks = cards.locator('.pick')
  const choices = page.locator('[data-call]')
  const readChoices = nodes => nodes.map(n => ({id:n.dataset.call, index:n.dataset.i, label:n.textContent}))
  assert.equal(await cards.count(), review.cards.length)
  assert.deepEqual(await picks.evaluateAll(nodes => nodes.map(n => n.dataset.id).sort()), review.cards)
  assert.deepEqual(await page.locator('[data-sk]').evaluateAll(nodes => nodes.map(n => n.dataset.sk).sort()), review.small)
  assert.deepEqual(await choices.evaluateAll(readChoices), review.choices)
  await page.locator('[data-big]').first().click()
  await page.locator('#big').waitFor({state:'visible'})
  await page.keyboard.press('Escape')
  await page.locator('#big').waitFor({state:'hidden'})
  const note = 'ملاحظة من اختبار العرض'
  const selected = await picks.first().getAttribute('data-id')
  await picks.first().click()
  await page.locator('[data-n]').fill(note)
  await choices.first().click()
  await page.reload()
  assert.equal(await page.locator('.card.on').count(), 1)
  assert.equal(await page.locator('.card.on .pick').getAttribute('data-id'), selected)
  assert.deepEqual(await page.locator('[data-call][aria-pressed=true]').evaluateAll(readChoices), [review.choices[0]])
  assert.equal(await page.locator('[data-n]').getAttribute('data-n'), selected)
  assert.equal(await page.locator('[data-n]').inputValue(), note)
  await page.locator('#copy').click()
  const text = page.locator('#out')
  await text.waitFor({state:'visible'})
  const copied = await text.inputValue()
  assert.ok(copied.includes(note) && copied.includes(review.choices[0].label))
  await page.evaluate(() => { window.allowDemoCopy = true })
  await page.locator('#copy').click()
  await page.waitForFunction(value => window.demoCopy === value, copied)
  await page.locator('#clear').click()
  await page.locator('#clear').click()
  await page.locator('.keep').first().click()
  assert.equal(await page.locator('.keep[aria-pressed=true]').count(), 1)
  assert.equal(await page.locator('.card.on').count(), 0)
  await fits(page)
}

async function run() {
  const targets = destinations(process.argv.slice(2))
  const { web, digest, review } = await inventory(targets)
  delete process.env.PWDEBUG
  delete process.env.DEBUG
  const { openBrowser } = await import('./harness.mjs')
  const browser = await openBrowser()
  try {
    for (const width of [320, 390, 1366]) {
      const context = await browser.newContext({viewport:{width, height:width === 320 ? 700 : 900},
        isMobile:width < 500, hasTouch:width < 500, locale:'ar-EG', timezoneId:'Africa/Cairo',
        acceptDownloads:false, serviceWorkers:'block'})
      try {
        const errors = []
        context.setDefaultTimeout(8000)
        await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value:{
          async writeText(text) {
            if (!window.allowDemoCopy) throw Error('Simulated clipboard denial')
            window.demoCopy = text
          },
        }}))
        await context.routeWebSocket(/.*/, socket => { errors.push('WebSocket'); return socket.close() })
        await context.route('**/*', route => {
          const request = route.request()
          const file = web.get(request.url())
          if (request.method() === 'GET' && file) return route.fulfill(file)
          errors.push('Unlisted request ' + request.method() + ' ' + request.resourceType())
          return route.abort('blockedbyclient')
        })
        const page = await context.newPage()
        page.on('pageerror', error => errors.push(error.message))
        await tour(page, targets, digest)
        if (targets.design) await decisions(page, targets, review)
        assert.equal(context.pages().length, 1)
        assert.deepEqual(errors, [])
        console.log('Passed', width, 'guide, APK link, family, reader and Back' + (targets.design ? ', decisions and clipboard fallback' : ''))
      } finally { await context.close() }
    }
  } finally { await browser.close() }
}

if (import.meta.main) await run()
