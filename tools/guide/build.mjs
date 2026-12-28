import { hash as digestOf } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { spawnSync } from 'node:child_process'
import { captures, reviewedCrop } from './crops.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(here, '../..')
const out = join(root, 'artifacts/guide')
const apkName = 'Awtad-demo.apk'
// Published folders are named by local date. Override the paths when the app and
// the guide are published on separate days or under different names.
const now = new Date()
const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
const { values } = parseArgs({ options: {
  shots: { type: 'string' },
  desktop: { type: 'boolean' },
  handover: { type: 'boolean' },
  app: { type: 'string', default: '../' + day + '-awtad/index.html' },
  design: { type: 'string' },
  apk: { type: 'string', default: 'artifacts/' + apkName },
} })

// A copied PC or phone URL must still follow the reader's current origin.
// These strict paths are valid unquoted HTML attributes. Publishing tools that
// rewrite quoted hrefs then leave links to sibling folders alone.
function reportPath(input) {
  const path = input.replace(/^https?:\/\/[\w.:[\]-]+(?=\/)/i, '')
  if ((input !== path && !URL.canParse(input)) ||
      !/^(?:\/|\.{1,2}\/)?(?:[a-z0-9_-]+\/)+index\.html$/i.test(path)) {
    throw Error('Use a report path such as ../awtad/index.html or its full HTTP(S) URL.')
  }
  return path
}
const app = reportPath(values.app)
const design = reportPath(values.design ?? app.replace(/\/index\.html$/i, '-design/index.html'))
const apkPath = resolve(root, values.apk)
const shots = values.shots === undefined ? undefined : resolve(root, values.shots)
const digest = bytes => digestOf('sha256', bytes)
const data = (type, bytes) => 'data:' + type + ';base64,' + bytes.toString('base64')
const template = name => readFileSync(join(here, name), 'utf8')
const font = join(root, 'node_modules/@expo-google-fonts/ibm-plex-sans-arabic')
const face = weight => data('font/ttf', readFileSync(join(font, weight, 'IBMPlexSansArabic_' + weight + '.ttf')))

function localFile(file) {
  if (!lstatSync(file).isFile()) throw Error('Expected a regular file at ' + file)
  return readFileSync(file)
}

if (basename(apkPath) !== apkName) throw Error('Only ' + apkName + ' can be packaged.')
const apk = localFile(apkPath)
const hash = digest(apk)
const sidecar = localFile(apkPath + '.sha256').toString('utf8').trim()
if (apk.length <= 4 || apk.readUInt32LE() !== 0x04034b50 || sidecar !== hash + '  ' + apkName) {
  throw Error('Demo APK or its SHA-256 sidecar failed verification. Guide unchanged.')
}

// The checked-in images are the reviewed v2 crops. If full frames are provided,
// verify the exact source AND resulting masked illustration before publishing.
const reviewed = {
  accounts: 'bcf55b65b2dbeae16f312179fe4f089b27ee9d19f35e857ab7004467a9762579',
  reading: '8e37f93724dbefad3a8129b043751fd0636c7066d907fcb6213bfc1fbe44a2d3',
  teacher: '4288006255bb9eb4c859ec778fde99cfbcab8ccc6cb7d5bbe3501c5d5e2420db',
  office: '8d313807c8ae7d4950aaa431307f4257d626722bede83d87a0769d9118dc368d',
}
const images = {}
for (const [key, capture] of Object.entries(captures)) {
  const bytes = localFile(join(here, 'images', key + '.webp'))
  if (digest(bytes) !== reviewed[key]) throw Error('Unreviewed guide image: ' + key)
  if (shots) {
    const cropped = await reviewedCrop(capture, localFile(join(shots, capture.file)))
    if (!bytes.equals(cropped)) throw Error('Guide crop differs from the reviewed image: ' + key)
  }
  const [, , width, height] = capture.crop
  const src = data('image/webp', bytes)
  images[key + 'Image'] = `<img width="${width}" height="${height}" src="${src}" alt="${capture.alt}">`
}

const icons = ['download', 'arrow', 'up', 'shield', 'users', 'book', 'teacher', 'calendar', 'mobile']
const iconSet = Object.fromEntries(icons.map(id => [id,
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`]))
function fill(name, context, mode = 'online') {
  let text = template(name).replace(/\{\{#(online|offline)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_, target, block) => target === mode ? block : '')
  if (mode === 'offline') {
    // The tour still names the same controls when the account picker is in the installed app.
    text = text.replaceAll(/<a href=\{\{app\}\}#login>([^<]+)<\/a>/g, '<b>$1</b>')
  }
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(context, key)) throw Error('Missing template field ' + key)
    return context[key]
  })
}
// Regenerate the ZIP directly from the verified demo assets. Never bundle a
// user-supplied archive or traverse an arbitrary folder of downloads.
const desktopName = 'Awtad-PC.zip'
let desktopZip, desktop = ''
if (values.desktop || values.handover || existsSync(join(out, desktopName))) {
  const { portablePage } = await import('../web/portable.mjs')
  const pack = spawnSync('python', ['-B', '-c', [
    'import io,sys,zipfile',
    'data=io.BytesIO()',
    'with zipfile.ZipFile(data,"w",zipfile.ZIP_DEFLATED) as z:',
    '    item=zipfile.ZipInfo("Awtad-demo.html")',
    '    z.writestr(item,sys.stdin.buffer.read(),compress_type=zipfile.ZIP_DEFLATED)',
    'sys.stdout.buffer.write(data.getvalue())',
  ].join('\n')], { input: Buffer.from(portablePage()), maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  if (pack.error || pack.status !== 0 || !pack.stdout?.length) {
    throw Error('Could not package the desktop demo. Check Python 3. ' + (pack.error || pack.stderr))
  }
  desktopZip = pack.stdout
  desktop = `<div class="desktop" id="desktop">
    <h2>تجربة على الكمبيوتر</h2>
    <p>فكّ ضغط الملف وافتح <bdi>Awtad-demo.html</bdi> في Chrome أو Edge. لا تحتاج إلى تثبيت أو شبكة لبدء التجربة.</p>
    <a class="button get" href="${desktopName}" download>${iconSet.download}تنزيل ملف <bdi>ZIP</bdi><bdi class="size" dir="ltr">${(desktopZip.length / 1e6).toFixed(1)} MB</bdi></a>
    <p>تظل التغييرات في المتصفّح على الجهاز نفسه. لا يتحدّث ملف <bdi>HTML</bdi> تلقائيًا. للتحديث فكّ ضغط النسخة الجديدة وافتح الملف الأحدث.</p>
  </div>`
}
const common = {
  desktop,
  ...images, ...iconSet, hash, size: (apk.length / 1e6).toFixed(1),
  icon: data('image/png', readFileSync(join(root, 'assets/icon-192.png'))),
  style: fill('style.css', { regular: face('400Regular'), bold: face('700Bold') }),
  art: template('arch.svg'),
}
const html = fill('page.html', { ...common, app, design })
// Keep this second page outside the publishable folder. The release tool reads stdout.
const offline = values.handover && fill('page.html', common, 'offline')
const files = new Map([
  ['index.html', html], [apkName, apk], [apkName + '.sha256', sidecar + '\n'],
  ['OFL.txt', readFileSync(join(font, 'LICENSE_FONT'))],
])

if (desktopZip) files.set(desktopName, desktopZip)

// --with-folder copies everything. Reject stale or unrelated content, including
// other packages, before writing anything. Never clean a directory on behalf of the caller.
mkdirSync(out, { recursive: true })
if (!lstatSync(out).isDirectory()) throw Error('Expected an ordinary guide directory.')
for (const file of readdirSync(out)) {
  const stat = lstatSync(join(out, file))
  if (!files.has(file) || !stat.isFile() || stat.nlink !== 1) throw Error('Unexpected guide entry ' + file)
}
for (const [name, bytes] of files) writeFileSync(join(out, name), bytes)
if (values.handover) {
  process.stdout.write(offline)
} else {
  console.log(join(out, 'index.html'), Buffer.byteLength(html), 'HTML bytes')
  console.log('App', app, 'Design', design)
  console.log(apkName, apk.length, 'bytes', hash)
}
