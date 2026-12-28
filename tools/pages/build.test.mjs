import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { render } from './build.mjs'

const project = join(import.meta.dirname, '../..')
const work = join(project, '.work/pages-test')
const demo = {
  'index.html': '<!doctype html><script src="_expo/static/js/web/index.js"></script>',
  'awtad-sw.js': 'const RELEASE = "test"\r\n',
  'manifest.webmanifest': '{"scope":"./"}',
  '_expo/static/js/web/index.js': Buffer.from([0, 255, 13, 10]),
}

function fixture(t) {
  mkdirSync(work, { recursive: true })
  const temp = mkdtempDisposableSync(join(work, 'site-'))
  t.after(() => temp.remove())
  const dist = join(temp.path, 'dist')
  const out = join(temp.path, 'site')
  for (const [name, data] of Object.entries(demo)) {
    mkdirSync(dirname(join(dist, name)), { recursive: true })
    writeFileSync(join(dist, name), data)
  }
  const build = (...args) => spawnSync(process.execPath, ['tools/pages/build.mjs', '--dist', dist, '--out', out, ...args],
    { cwd: project, encoding: 'utf8', windowsHide: true, timeout: 20_000 })
  return { temp: temp.path, dist, out, build }
}
function built(t, ...args) {
  const site = fixture(t)
  const result = site.build(...args)
  assert.equal(result.status, 0, result.stderr)
  return { ...site, html: readFileSync(join(site.out, 'index.html'), 'utf8') }
}

test('the site has the showcase page, the Jekyll opt-out and an untouched copy of the app', t => {
  const { out } = built(t)
  assert.equal(readFileSync(join(out, '.nojekyll')).length, 0)
  const copied = readdirSync(join(out, 'app'), { recursive: true, withFileTypes: true }).filter(item => item.isFile())
    .map(item => relative(join(out, 'app'), join(item.parentPath, item.name)).replaceAll('\\', '/'))
  assert.deepEqual(copied.sort(), Object.keys(demo).sort())
  for (const [name, data] of Object.entries(demo)) assert.deepEqual(readFileSync(join(out, 'app', name)), Buffer.from(data), name)
})

test('every local link resolves and nothing loads from another site', t => {
  const { out, html } = built(t)
  const page = html.replace(/<script>[\s\S]*?<\/script>/g, '')
  const ids = new Set([...page.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]))
  const links = [...page.matchAll(/<(\w+)[^>]*?\s(src|href)="([^"]*)"/g)]
  assert.ok(links.length > 30)
  for (const [, tag, , url] of links) {
    if (url.startsWith('https://')) {
      assert.equal(tag, 'a', 'External resource ' + url)
      assert.ok(url.startsWith('https://github.com/MahmoudKhodier/awtad-academy'), url)
    } else if (url.startsWith('#')) assert.ok(ids.has(url.slice(1)), 'Missing section ' + url)
    else {
      assert.match(url, /^\.\//)
      const path = join(out, url.split('#')[0])
      assert.ok(existsSync(statSync(path).isDirectory() ? join(path, 'index.html') : path), 'Broken link ' + url)
    }
  }
  const css = readFileSync(join(out, 'assets/style.css'), 'utf8')
  assert.ok(!/@import|https?:/.test(css))
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(existsSync(join(out, 'assets', url)), url)
  for (const name of ['accounts', 'reading', 'teacher', 'office']) {
    assert.ok(page.includes('./assets/' + name + '.webp'), name)
  }
  for (const [, path] of page.matchAll(/\/blob\/main\/([^"]+)/g)) assert.ok(existsSync(join(project, path)), path)
})

test('Arabic comes first and every phrase has both languages', t => {
  const { html } = built(t)
  assert.match(html, /<html lang="ar" dir="rtl">/)
  for (const text of ['افتح التطبيق التفاعلي الآن', 'تحميل أندرويد APK', 'نسخة الكمبيوتر بدون إنترنت', 'جرّب هذا الدور',
    'Open the interactive app now', 'Download Android APK', 'Offline PC version', 'Try this role']) assert.ok(html.includes(text), text)
  const count = pattern => [...html.matchAll(pattern)].length
  assert.equal(count(/<span class="ar" lang="ar">/g), count(/<span class="en" lang="en">/g))
  for (const [, ar, en] of html.matchAll(/data-ar="([^"]*)" data-en="([^"]*)"/g)) {
    assert.match(ar, /[\u0600-\u06ff]/)
    assert.match(en, /[a-z]/i)
  }
})

test('all five roles are connected tabs with three steps and a way into the app', t => {
  const { html } = built(t)
  const tabs = [...html.matchAll(/role="tab" id="([^"]+)" aria-controls="([^"]+)"/g)]
  assert.equal(tabs.length, 5)
  for (const [, , id] of tabs) {
    const panel = html.split(`<section id="${id}"`)[1].split('</section>')[0]
    assert.equal(panel.match(/<li>/g).length, 3, id)
    assert.ok(panel.includes('href="./app/#login"'), id)
    assert.match(panel, /<img [^>]*alt="[^"]+"/)
  }
})

// Runs the page's own script against the few browser features it uses.
function visit(html, { hash = '', saved = {}, blocked = false } = {}) {
  const element = (id, controls) => ({
    id, dataset: {}, attributes: { 'aria-controls': controls }, listeners: {},
    getAttribute(name) { return this.attributes[name] },
    setAttribute(name, value) { this.attributes[name] = String(value) },
    addEventListener(name, run) { this.listeners[name] = run },
    focus() {},
  })
  const tabs = [...html.matchAll(/role="tab" id="([^"]+)" aria-controls="([^"]+)"/g)].map(([, id, role]) => element(id, role))
  const others = new Map()
  const byId = id => others.get(id) ?? others.set(id, element(id)).get(id)
  const window = element('window')
  const location = { hash }
  const storage = {
    getItem(key) { if (blocked) throw Error('Storage is off'); return saved[key] ?? null },
    setItem(key, value) { if (blocked) throw Error('Storage is off'); saved[key] = value },
  }
  runInNewContext(html.match(/<script>(?=\s*const page)([\s\S]*?)<\/script>/)[1], {
    window, location, localStorage: storage, sessionStorage: storage,
    history: { state: null, replaceState(state, title, url) { location.hash = url } },
    document: {
      documentElement: { lang: 'ar', dir: 'rtl' }, getElementById: byId,
      querySelectorAll: selector => selector === '[role=tab]' ? tabs : [],
    },
  })
  return {
    saved, location,
    open() {
      const on = tabs.filter(tab => tab.attributes['aria-selected'] === 'true').map(tab => tab.attributes['aria-controls'])
      const shown = tabs.map(tab => tab.attributes['aria-controls']).filter(role => !byId(role).hidden)
      assert.deepEqual(shown, on)
      return on.join()
    },
    click(role) { tabs.find(tab => tab.attributes['aria-controls'] === role).listeners.click() },
    key(role, key) { tabs.find(tab => tab.attributes['aria-controls'] === role).listeners.keydown({ key, preventDefault() {} }) },
    go(target) { location.hash = target; window.listeners.hashchange() },
  }
}

test('the chosen role survives a reload and coming back from the app', t => {
  const { html } = built(t)
  const first = visit(html)
  assert.equal(first.open(), 'family')
  assert.equal(first.location.hash, '')
  first.click('teacher')
  assert.equal(first.open(), 'teacher')
  assert.equal(first.location.hash, '#teacher')
  assert.equal(visit(html, { hash: '#teacher' }).open(), 'teacher')
  // Another section in the address, or none, falls back to the saved role.
  for (const hash of ['', '#downloads']) assert.equal(visit(html, { hash, saved: { ...first.saved } }).open(), 'teacher')
  // A role link wins over an older choice and becomes the saved one.
  const linked = visit(html, { hash: '#visitor', saved: { ...first.saved } })
  assert.equal(linked.open(), 'visitor')
  assert.equal(visit(html, { saved: linked.saved }).open(), 'visitor')
  linked.go('#downloads')
  assert.equal(linked.open(), 'visitor')
  linked.go('#management')
  assert.equal(linked.open(), 'management')
  linked.key('management', 'ArrowLeft')
  assert.equal(linked.open(), 'visitor')
  assert.equal(linked.location.hash, '#visitor')
  // Unknown values and blocked storage still leave one working tab.
  assert.equal(visit(html, { hash: '#nobody', saved: { 'awtad.showcase.role': 'gone' } }).open(), 'family')
  const blocked = visit(html, { blocked: true })
  blocked.click('coordinator')
  assert.equal(blocked.open(), 'coordinator')
})

test('the banner says this is an unofficial proposal and the wording stays plain', t => {
  const { html } = built(t)
  const banner = html.split('<aside class="privacy"')[1].split('</aside>')[0]
  for (const text of ['عرض تفاعلي مقترح وغير رسمي', 'ينتظر اعتماد الأكاديمية', 'unofficial interactive demo proposal',
    'awaits the academy’s official approval', 'sample data', 'Do not enter real personal data']) assert.ok(banner.includes(text), text)
  for (const text of ['>Try a role<', '>Developers<', '>Try a sample application<', 'يتم تحديثه تلقائيًا',
    'Screenshots show the Arabic interface. The app opens in your selected language.']) assert.ok(html.includes(text), text)
  assert.ok(!/made-up|practice application|يتحدّث وحده/.test(html))
})

test('release and source links follow the chosen repository', t => {
  const { html } = built(t, '--repo', 'example/school')
  for (const name of ['Awtad-demo.apk', 'Awtad-demo.apk.sha256', 'Awtad-PC.zip', 'Awtad-PC.zip.sha256', 'Awtad-handover.zip']) {
    assert.ok(html.includes(`"https://github.com/example/school/releases/latest/download/${name}"`), name)
  }
  assert.ok(!html.includes('MahmoudKhodier'))
})

test('an incomplete web build stops before touching the last good site', t => {
  const { dist, out, build } = built(t)
  const before = readFileSync(join(out, 'index.html'))
  for (const name of ['_expo', 'manifest.webmanifest', 'awtad-sw.js', 'index.html', '']) {
    rmSync(join(dist, name), { recursive: true })
    const result = build()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Missing .*build:web/s)
    assert.deepEqual(readFileSync(join(out, 'index.html')), before)
  }
})

test('a rebuild replaces the earlier site and nothing else', t => {
  const { temp, dist, out, build } = built(t)
  writeFileSync(join(out, 'app/stale.js'), '')
  assert.equal(build().status, 0)
  assert.ok(!existsSync(join(out, 'app/stale.js')))
  assert.deepEqual(readdirSync(temp).sort(), ['dist', 'site'])

  const other = join(temp, 'other')
  mkdirSync(other)
  writeFileSync(join(other, 'notes.txt'), 'keep')
  for (const target of [other, dist, temp, join(dist, 'site'), project]) {
    const result = build('--out', target)
    assert.equal(result.status, 1, target)
    assert.match(result.stderr, /Refusing to replace|separate from/)
  }
  assert.equal(readFileSync(join(other, 'notes.txt'), 'utf8'), 'keep')
  assert.ok(existsSync(join(dist, 'index.html')))
  assert.equal(build('--repo', 'not a repo').status, 1)
})

test('unfinished template text fails', () => {
  assert.equal(render('<p title="[[أ||a]]">[[ب||b]] {{x}}</p>', { x: 1 }),
    '<p title="أ" data-copy="title" data-ar="أ" data-en="a"><span class="ar" lang="ar">ب</span><span class="en" lang="en">b</span> 1</p>')
  assert.throws(() => render('{{gone}}', {}), /Missing template field/)
  assert.throws(() => render('[[عربي فقط]]', {}), /Unfinished/)
})
