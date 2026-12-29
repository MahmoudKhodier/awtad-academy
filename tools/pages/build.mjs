// Assemble the public GitHub Pages site: the showcase page at the root, the demo PWA in app/.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(here, '../..')
const font = 'node_modules/@expo-google-fonts/ibm-plex-sans-arabic/'
const required = { 'index.html': 'isFile', 'awtad-sw.js': 'isFile', 'manifest.webmanifest': 'isFile', '_expo': 'isDirectory' }
const assets = {
  'regular.ttf': font + '400Regular/IBMPlexSansArabic_400Regular.ttf',
  'bold.ttf': font + '700Bold/IBMPlexSansArabic_700Bold.ttf',
  'OFL.txt': font + 'LICENSE_FONT',
  'icon-192.png': 'assets/icon-192.png',
  'style.css': 'tools/pages/style.css',
  'showcase-poster.webp': 'docs/media/showcase-poster.webp',
  ...Object.fromEntries(['accounts', 'reading', 'teacher', 'office']
    .map(name => [name + '.webp', 'tools/guide/images/' + name + '.webp'])),
}

// Only double quotes need escaping. The one caller puts the result inside a double-quoted attribute,
// where a quote is the only character that can end the value. The text comes from template.html, which
// is reviewed in this repository and may contain entities on purpose, so & must stay as written.
// The other inputs are arch.svg from this repository and --repo, which buildPages checks against
// owner/name before use, so it cannot carry quotes or markup. Never pass visitor or network text here.
const escape = text => text.replaceAll('"', '&quot;')

// The template keeps both languages side by side as [[Arabic||English]].
// Text becomes two spans and CSS shows one. Attributes start in Arabic and the page script swaps them.
export function render(template, context) {
  const html = template
    .replace(/\s([\w-]+)="\[\[([^"]*?)\|\|([^"]*?)\]\]"/g, (_, name, ar, en) =>
      ` ${name}="${escape(ar)}" data-copy="${name}" data-ar="${escape(ar)}" data-en="${escape(en)}"`)
    .replace(/\[\[([\s\S]*?)\|\|([\s\S]*?)\]\]/g, '<span class="ar" lang="ar">$1</span><span class="en" lang="en">$2</span>')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(context, key)) throw Error('Missing template field ' + key)
      return context[key]
    })
  if (/\[\[|\]\]|\{\{|\}\}/.test(html)) throw Error('Unfinished text in the Pages template')
  return html
}

const inside = (parent, child) => {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith('..' + sep) && resolve(parent, path) === child)
}

export function buildPages(args) {
  const { values } = parseArgs({ args, options: {
    dist: { type: 'string', default: 'dist' },
    out: { type: 'string', default: '.work/gh-pages' },
    repo: { type: 'string', default: 'MahmoudKhodier/awtad-academy' },
  } })
  if (!/^[a-z\d-]+\/[\w.-]+$/i.test(values.repo)) throw Error('Use --repo owner/name')
  const dist = resolve(root, values.dist)
  const out = resolve(root, values.out)
  for (const [name, type] of Object.entries(required)) {
    if (!lstatSync(join(dist, name), { throwIfNoEntry: false })?.[type]()) {
      throw Error('Missing ' + join(dist, name) + '. Run npm run build:web -- --demo first.')
    }
  }
  if (inside(out, root) || inside(out, dist) || inside(dist, out)) {
    throw Error('Choose an output folder separate from the project and the web build')
  }
  // Only ever replace an earlier Pages build. Anything else in the way belongs to someone.
  const existing = lstatSync(out, { throwIfNoEntry: false })
  if (existing && (!existing.isDirectory() || (readdirSync(out).length &&
      !['.nojekyll', 'index.html', 'app/index.html'].every(name => existsSync(join(out, name)))))) {
    throw Error('Refusing to replace ' + out + ', which is not an earlier Pages build')
  }

  const videoSource = join(root, 'artifacts/Awtad-Showcase.mp4')
  const hasVideo = lstatSync(videoSource, { throwIfNoEntry: false })?.isFile() ?? false
  const video = hasVideo
    ? '<video class="reel" controls playsinline preload="metadata" poster="./assets/showcase-poster.webp" src="./assets/Awtad-Showcase.mp4"></video>'
    : `<a class="poster-link" href="https://github.com/${values.repo}/releases/latest/download/Awtad-Showcase.mp4"><img class="reel" src="./assets/showcase-poster.webp" width="1280" height="720" alt="أكاديمية أوتاد — الفيديو التعريفي · Awtad Academy showcase video"></a>`

  const html = render(readFileSync(join(here, 'template.html'), 'utf8'), {
    repo: values.repo,
    name: values.repo.split('/')[1],
    arch: readFileSync(join(root, 'tools/guide/arch.svg'), 'utf8'),
    video,
  })
  const stage = out + '.partial-' + process.pid
  try {
    mkdirSync(join(stage, 'assets'), { recursive: true })
    cpSync(dist, join(stage, 'app'), { recursive: true })
    for (const [name, source] of Object.entries(assets)) writeFileSync(join(stage, 'assets', name), readFileSync(join(root, source)))
    if (hasVideo) cpSync(videoSource, join(stage, 'assets/Awtad-Showcase.mp4'))
    writeFileSync(join(stage, 'index.html'), html)
    // Without this file GitHub Pages runs Jekyll, which drops app/_expo.
    writeFileSync(join(stage, '.nojekyll'), '')
    if (existing) rmSync(out, { recursive: true, maxRetries: 3 })
    mkdirSync(dirname(out), { recursive: true })
    renameSync(stage, out)
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
  }
  return out
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { console.log('Built the Pages site in ' + buildPages(process.argv.slice(2))) }
  catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
