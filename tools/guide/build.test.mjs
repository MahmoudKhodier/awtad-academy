import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import {
  appendFileSync, copyFileSync, mkdirSync, mkdtempDisposableSync, readdirSync,
  readFileSync, realpathSync, writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { captures, reviewedCrop } from './crops.mjs'

const project = realpathSync(join(import.meta.dirname, '../..'))
const work = join(project, '.work/v2/guide-dev')
const font = 'node_modules/@expo-google-fonts/ibm-plex-sans-arabic'
const faces = ['400Regular', '700Bold'].map(weight => font + '/' + weight + '/IBMPlexSansArabic_' + weight + '.ttf')
const illustrations = ['accounts', 'reading', 'teacher', 'office'].map(key => 'tools/guide/images/' + key + '.webp')
const apkName = 'Awtad-demo.apk'
const demo = Buffer.from('PK\x03\x04synthetic demo')
const checksum = bytes => hash('sha256', bytes) + '  ' + apkName + '\n'

function fixture(t) {
  mkdirSync(work, { recursive: true })
  assert.equal(realpathSync(work), work)
  const temp = mkdtempDisposableSync(join(work, 'guide-test-'))
  t.after(() => temp.remove())
  const root = temp.path
  // build.mjs derives its output directory from its own location. Only run the copy.
  const generator = 'tools/guide/build.mjs'
  for (const file of [
    generator, 'tools/guide/crops.mjs', 'tools/guide/page.html', 'tools/guide/style.css', 'tools/guide/arch.svg',
    ...illustrations, 'assets/icon-192.png', ...faces, font + '/LICENSE_FONT',
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    copyFileSync(join(project, file), join(root, file))
  }
  mkdirSync(join(root, 'artifacts'))
  const apk = join(root, 'artifacts', apkName)
  writeFileSync(apk, demo)
  writeFileSync(apk + '.sha256', checksum(demo))

  function build(args = [], failure) {
    const result = spawnSync(process.execPath, [generator, ...args], {
      cwd: root, windowsHide: true, encoding: 'utf8', timeout: 10_000,
    })
    assert.ifError(result.error)
    assert.equal(result.status, failure ? 1 : 0, result.stderr || result.stdout)
    if (failure) assert.match(result.stderr, failure)
    return args.includes('--handover') ? result.stdout : result.stderr
  }
  return { root, apk, out: join(root, 'artifacts/guide'), build }
}

function snapshot(out) {
  return Object.fromEntries(readdirSync(out).map(name => [name, hash('sha256', readFileSync(join(out, name)))]))
}

test('guide builds with just the reviewed images and keeps phone links on the reader’s site', t => {
  const { out, build } = fixture(t)
  const app = '/reports/demo/index.html'
  const design = '/reports/design-notes/index.html'
  build(['--app', 'http://phone.invalid:4186' + app, '--design', 'https://pc.invalid' + design])
  assert.deepEqual(readdirSync(out).sort(), [apkName, apkName + '.sha256', 'OFL.txt', 'index.html'])
  assert.deepEqual(readFileSync(join(out, apkName)), demo)
  assert.equal(readFileSync(join(out, apkName + '.sha256'), 'utf8'), checksum(demo))
  assert.deepEqual(readFileSync(join(out, 'OFL.txt')), readFileSync(join(project, font, 'LICENSE_FONT')))

  const html = readFileSync(join(out, 'index.html'), 'utf8')
  assert.ok(html.includes(hash('sha256', demo)))
  for (const file of [apkName, apkName + '.sha256']) assert.ok(html.includes('href="' + file + '"'), file)
  assert.ok(!/phone\.invalid|pc\.invalid|\{\{\w+\}\}/.test(html))
  // Some publishing tools rewrite quoted links to sibling folders.
  const links = [...html.matchAll(/\bhref=(\/[^\s>]+)/g)].map(match => match[1])
  for (const path of [app, app + '#login', design, design + '#calls-sec']) {
    assert.ok(links.includes(path), 'Missing report link ' + path)
  }
  const images = [...html.matchAll(/\bsrc="data:image\/webp;base64,([^"]+)"/g)].map(match => match[1])
  assert.equal(images.length, illustrations.length)
  for (const file of illustrations) assert.ok(images.includes(readFileSync(join(project, file), 'base64')), file)
  assert.ok(html.includes('data:image/png;base64,' + readFileSync(join(project, 'assets/icon-192.png'), 'base64')))
  for (const file of faces) {
    assert.ok(html.includes('data:font/ttf;base64,' + readFileSync(join(project, file), 'base64')), file)
  }
})

test('the default paths match daily sibling reports and the guide includes all demo roles and language controls', t => {
  const { out, build } = fixture(t)
  const localDay = () => new Date().toLocaleDateString('sv-SE')
  const before = localDay()
  build()
  const html = readFileSync(join(out, 'index.html'), 'utf8')
  const app = html.match(/href=\.\.\/(\d{4}-\d{2}-\d{2}-awtad)\/index\.html#login>/)?.[1]
  assert.ok([before, localDay()].some(date => app === date + '-awtad'))
  assert.ok(html.includes('href=../' + app + '-design/index.html#calls-sec>'))
  for (const label of ['الطالب ووليّ الأمر', 'المعلّم', 'الإداري', 'الإدارة', 'التصفّح كزائر',
    'English', 'عربي', 'أدوات', 'تحديث التطبيق', 'خلال ثانيتين', 'التحديث جاهز', 'متابعة طلب', 'لا يتحدّث هذا الملف تلقائيًا']) assert.ok(html.includes(label), label)
})

test('the handover guide is self-contained and leaves the online edition unchanged', t => {
  const { root, out, build } = fixture(t)
  mkdirSync(join(root, 'tools/web'))
  writeFileSync(join(root, 'tools/web/portable.mjs'), 'export function portablePage() { return "synthetic" }')
  const args = ['--app', '../demo/index.html', '--design', '../design/index.html']
  build(['--desktop', ...args])
  const before = snapshot(out)
  const offline = build(['--handover', ...args])
  assert.deepEqual(snapshot(out), before)
  assert.match(offline, /^<!doctype html>/)
  assert.match(offline, /دليل التجربة دون اتصال/)
  assert.match(offline, /Awtad-demo\.html/)
  assert.doesNotMatch(offline, /#login|#calls-sec|\.\.\/|قرارات تصميم أوتاد|افتح نسخة الويب|\{\{/)
  const local = new Set()
  for (const [, target] of offline.matchAll(/\b(?:src|href)=["']?([^'"\s>]+)/g)) {
    if (target.startsWith('#')) assert.ok(offline.includes('id="' + target.slice(1) + '"'), target)
    else if (!target.startsWith('data:')) local.add(target)
  }
  assert.deepEqual(local, new Set([apkName, apkName + '.sha256', 'Awtad-PC.zip']))
  for (const file of illustrations) {
    assert.ok(offline.includes('data:image/webp;base64,' + readFileSync(join(project, file), 'base64')))
  }
  assert.equal(build(['--handover', '--app', '/different/index.html']), offline)
})

test('relative targets keep both the site and any deployment prefix and infer the matching design path', t => {
  const { out, build } = fixture(t)
  build(['--app', '../awtad-v2/index.html'])
  let html = readFileSync(join(out, 'index.html'), 'utf8')
  for (const host of ['http://pc.invalid:4700', 'https://phone.invalid']) {
    const guide = host + '/release/guide/index.html'
    const links = [...html.matchAll(/\bhref=([^"\s>]+)/g)].map(match => new URL(match[1], guide).href)
    for (const path of ['awtad-v2/index.html#login', 'awtad-v2-design/index.html#calls-sec']) {
      assert.ok(links.includes(host + '/release/' + path))
    }
  }
  build(['--app', './web/index.html', '--design', '../decisions/index.html'])
  html = readFileSync(join(out, 'index.html'), 'utf8')
  assert.ok(html.includes('href=./web/index.html#login>'))
  assert.ok(html.includes('href=../decisions/index.html#calls-sec>'))
})

test('unsafe or ambiguous report URLs cannot replace a verified guide', t => {
  const { out, build } = fixture(t)
  build()
  const before = snapshot(out)
  for (const path of ['//other.invalid/site/index.html', 'https://user@host.invalid/app/index.html',
    'https://host.invalid:invalid/app/index.html', '/site/index.html#login', '../site/index.html?query',
    '../site/../other/index.html', 'javascript:alert(1)', 'site/index.html onfocus=alert(1)',
    '../site%20name/index.html', 'https://host.invalid/a/../b/index.html']) {
    build(['--app', path], /Use a report path/)
  }
  build(['--design', '/../bad/index.html'], /Use a report path/)
  assert.deepEqual(snapshot(out), before)
})

test('unreviewed PNGs block generation before any existing output changes', async t => {
  const { root, out, build } = fixture(t)
  build()
  const before = snapshot(out)
  const png = await sharp({ create: { width: 390, height: 844, channels: 3, background: '#ff00aa' } }).png().toBuffer()
  mkdirSync(join(root, 'shots'))
  writeFileSync(join(root, 'shots', captures.accounts.file), png)
  build(['--shots', 'shots', '--app', '/new/index.html'], /Unreviewed guide capture: public-login\.png/)
  assert.deepEqual(snapshot(out), before)
})

test('the four v2 illustrations keep the reviewed dimensions and carry no source metadata', async () => {
  for (const [key, capture] of Object.entries(captures)) {
    const image = sharp(join(project, 'tools/guide/images', key + '.webp'))
    const metadata = await image.metadata()
    assert.equal(metadata.format, 'webp')
    assert.deepEqual([metadata.width, metadata.height], capture.crop.slice(2), key)
    for (const name of ['exif', 'icc', 'iptc', 'xmp']) assert.equal(metadata[name], undefined)
  }
})

test('the masks erase every underlying pixel within each reviewed rectangle', async () => {
  // Two different full frames must produce identical pixels inside the masks.
  // The unmasked corner confirms the correct source was used in each case.
  const frames = await Promise.all(['#ff00aa', '#33ff00'].map(background =>
    sharp({ create: { width: 390, height: 844, channels: 3, background } }).png().toBuffer()))
  for (const capture of Object.values(captures).filter(item => item.masks)) {
    const [first, second] = await Promise.all(frames.map(async input =>
      sharp(await reviewedCrop({ ...capture, sha256: hash('sha256', input) }, input)).removeAlpha().raw().toBuffer()))
    assert.notDeepEqual(first.subarray(0, 3), second.subarray(0, 3))
    for (const [left, top, width, height] of capture.masks) {
      for (let row = top; row < top + height; row++) {
        const start = (row * capture.crop[2] + left) * 3
        const end = start + width * 3
        assert.deepEqual(first.subarray(start, end), second.subarray(start, end), capture.file + ' row ' + row)
      }
    }
  }
})

test('changing any reviewed WebP leaves the last good guide intact', t => {
  const { root, out, build } = fixture(t)
  build()
  const before = snapshot(out)
  for (const file of illustrations) {
    const copy = join(root, file)
    appendFileSync(copy, 'edited')
    build(['--app', '/new/index.html'], /Unreviewed guide image/)
    assert.deepEqual(snapshot(out), before, file)
    copyFileSync(join(project, file), copy)
  }
})

test('a stale APK checksum or invalid ZIP header cannot replace a good guide', t => {
  const { apk, out, build } = fixture(t)
  build()
  const before = snapshot(out)
  appendFileSync(apk, 'edited')
  build([], /APK or its SHA-256/)
  assert.deepEqual(snapshot(out), before)

  const invalid = Buffer.from('not a ZIP')
  writeFileSync(apk, invalid)
  writeFileSync(apk + '.sha256', checksum(invalid))
  build([], /APK or its SHA-256/)
  assert.deepEqual(snapshot(out), before)
})

test('an unexpected private file blocks publication before any output is written', t => {
  const { out, build } = fixture(t)
  mkdirSync(out)
  writeFileSync(join(out, 'private.txt'), 'synthetic')
  build([], /Unexpected guide entry private\.txt/)
  assert.deepEqual(readdirSync(out), ['private.txt'])
  assert.equal(readFileSync(join(out, 'private.txt'), 'utf8'), 'synthetic')
})
