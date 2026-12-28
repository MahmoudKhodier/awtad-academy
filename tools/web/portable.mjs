// Build one file for a private, disconnected desktop walkthrough. The installed
// web app and connected builds keep their own manifest and service worker.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { demoRelease } from './installed.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const report = 'https://awtad.invalid/demo/index.html'
const format = (mime, bytes) => 'data:' + mime + ';base64,' + bytes.toString('base64')
const type = { ttf: 'font/ttf', png: 'image/png', ico: 'image/x-icon' }

export function portablePage(directory = join(root, 'dist')) {
  // Check the Metro client is the local demo before embedding anything.
  const { release, files, scope } = demoRelease(report, directory)
  const assets = new Map()
  for (const [url, expected] of files) {
    const name = url.slice(scope.length).split('?')[0]
    const path = join(directory, name)
    assert.ok(lstatSync(path).isFile(), 'Expected regular file ' + name)
    const bytes = readFileSync(path)
    assert.equal('sha256-' + createHash('sha256').update(bytes).digest('base64'), expected, name)
    assets.set(name, bytes)
  }
  let html = assets.get('index.html').toString('utf8')
  const entry = [...assets.keys()].find(name => name.endsWith('.js'))
  assert.equal([...assets.keys()].filter(name => name.endsWith('.js')).length, 1)
  assert.ok(html.includes('src="' + entry + '?v='), 'Unexpected script reference')
  let js = assets.get(entry).toString('utf8')
  for (const [file, bytes] of assets) {
    if (!file.startsWith('assets/')) continue
    const mime = type[file.split('.').pop()]
    assert.ok(mime && js.includes('"./' + file + '"'), 'Unsupported asset ' + file)
    js = js.replaceAll('"./' + file + '"', () => JSON.stringify(format(mime, bytes)))
  }
  assert.ok(!js.includes('./assets/'), 'Unresolved local asset')
  html = html.replace(/\s*<link rel="(?:manifest|apple-touch-icon)"[^>]*>/g, '')
    .replace(/<link rel="icon"[^>]*>/, () => '<link rel="icon" href="' + format(type.ico, assets.get('favicon.ico')) + '">')
  const offset = html.indexOf('<script src=')
  assert.ok(offset > html.indexOf('id="root"') && offset > 0)
  const head = html.slice(0, offset)
  assert.doesNotMatch(head, /<script\b|(?:src|href)="(?!data:)/i)
  // An opaque file origin cannot register a service worker. Every resource
  // needed for the first launch is in the document itself.
  return head + '<!-- Awtad local demo ' + release + ' -->\n' +
    '<script>if (!location.hash) history.replaceState(null, "", "#login")</script>\n' +
    '<script defer src="' + format('text/javascript;charset=utf-8', Buffer.from(js)) + '"></script>\n</body>\n</html>\n'
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  const html = portablePage()
  const dir = join(root, 'artifacts', 'portable')
  mkdirSync(dir, { recursive: true })
  const output = join(dir, 'Awtad-demo.html')
  writeFileSync(output, html)
  console.log(output, Buffer.byteLength(html), 'bytes', createHash('sha256').update(html).digest('hex'))
}
