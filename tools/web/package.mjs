import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('base64');
const revision = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 20);
const text = file => readFileSync(file, 'utf8');
// Git checkout preferences must not trigger a new release on otherwise identical installs.
const scriptText = file => text(file).replaceAll('\r\n', '\n');
const entry = /^_expo\/static\/js\/web\/index-[\da-f]{32}\.js$/;
const staticAsset = /\.(?:ttf|otf|woff2?|png|jpe?g|gif|svg|avif|webp|ico)$/i;
const publicPath = /^(?:\.)?\/(?:assets\/|_expo\/static\/)/;

// Metro emits strings for fonts and { uri, width, height } for RN images.
// Edit literal ranges only. Don't patch arbitrary text, regexes, remote URLs or comments.
function relocateJS(source, name, relocate) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  if (file.parseDiagnostics.length) throw new Error('Cannot parse Metro script ' + name);
  const parts = [];
  let offset = 0;
  function visit(node) {
    if (ts.isStringLiteralLike(node) && publicPath.test(node.text)) {
      const url = relocate(node.text);
      if (url !== node.text) {
        parts.push(source.slice(offset, node.getStart(file)), JSON.stringify(url));
        offset = node.end;
      }
    } else {
      ts.forEachChild(node, visit);
    }
  }
  visit(file);
  return parts.join('') + source.slice(offset);
}

function relocateCSS(source, relocate) {
  return source.replace(/url\(\s*(['"]?)(\/(?:assets|_expo\/static)\/[^'")]+)\1\s*\)/gi,
    (_, quote, url) => 'url(' + quote + relocate(url.trim()).replace(/^\.\//, '') + quote + ')');
}

function assertLocal(directory, name) {
  if (/[\\:?#%\x00-\x1f]/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Unsafe export path ' + name);
  }
  let file = directory;
  for (const part of name.split('/')) {
    file = join(file, part);
    if (lstatSync(file).isSymbolicLink()) throw new Error('Unexpected symlink in ' + file);
  }
  if (!lstatSync(file).isFile() || lstatSync(file).nlink !== 1) throw new Error('Expected regular file ' + file);
  return file;
}

export function packageWeb(target = 'dist') {
  const directory = resolve(root, target);
  const folder = relative(root, directory).split(sep).join('/');
  if (!/^(?:\.work\/web-release\/(?:[\w-]+\/)*)?dist$/.test(folder)) {
    throw new Error('Expected dist or an isolated dist under .work/web-release');
  }
  const read = name => readFileSync(assertLocal(root, folder + '/' + name));
  const { expo } = JSON.parse(text(join(root, 'app.json')));
  const { web } = expo;
  let html = read('index.html').toString();
  const meta = JSON.parse(read('metadata.json'));
  if (expo.slug !== 'awtad-academy' || meta.bundler !== 'metro' || !html.includes('<title>' + web.name + '</title>') ||
      !html.includes('<div id="root">') || !html.includes('</head>') || !html.includes('</body>') ||
      /<base\b|<link\b[^>]*\brel=["']manifest/i.test(html)) {
    throw new Error('Expected a fresh Awtad Metro web export with the standard Expo HTML template');
  }
  const icons = ['icon-192.png', 'icon-512.png'];
  for (const name of [...icons, 'manifest.webmanifest', 'awtad-sw.js', 'sw.js']) {
    if (existsSync(join(directory, name))) throw new Error('Refusing to overwrite ' + name + '. Export a fresh Metro build first.');
  }

  // Build a graph from the page, never from a directory walk. Only referenced
  // Metro code, images and fonts are candidates for offline storage.
  const files = new Map();
  const changes = new Map();
  const queue = new Set();
  const moves = new Map();
  const include = (name, bytes, generated = false) => {
    files.set(name, bytes);
    if (generated) changes.set(name, bytes);
  };
  function relocate(url, from = 'index.html') {
    if (!publicPath.test(url)) return url;
    const [, name, suffix] = url.match(/^\.?\/([^?#]+)(.*)$/);
    const source = decodeURIComponent(name);
    const isFile = !!posix.extname(source);
    // serve-report skips node_modules. Keep Metro's filenames and give each
    // dependency directory a distinct URL-safe path, including scoped packages.
    let path = source;
    if (source.startsWith('assets/') && source.split('/').includes('node_modules')) {
      const parent = isFile ? posix.dirname(source) : source.replace(/\/$/, '');
      path = 'assets/pkg-' + revision(parent) + source.slice(parent.length);
    }
    // RN also emits directory prefixes as httpServerLocation in some bundles.
    if (!isFile) return './' + (path === source ? name : path) + suffix;
    const existing = moves.get(path) ?? (files.has(path) ? path : undefined);
    if (existing && existing !== source) throw new Error('Conflicting asset path ' + path);
    if (!files.has(path)) {
      if (path.startsWith('_expo/static/') && /\.(?:js|css)$/.test(path)) {
        queue.add(path);
        include(path, read(source));
      } else if (staticAsset.test(path)) {
        include(path, read(source));
      } else {
        // Validate other references without buffering media or including it offline.
        assertLocal(root, folder + '/' + source);
      }
      if (path !== source) moves.set(path, source);
    }
    const rel = posix.relative(posix.dirname(from), path);
    return (rel.startsWith('../') ? '' : './') + rel + suffix;
  }

  // Process HTML before traversing dependencies. In CSS relative URLs resolve
  // against the stylesheet, in Expo JS they resolve against the current page.
  html = html.replace(/\b(src|href)=(["'])(\.?\/(?:assets|_expo\/static)\/[^"']+)\2/gi,
    (_, attr, quote, url) => attr + '=' + quote + relocate(url) + quote);
  html = relocateCSS(html, url => relocate(url));
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']\.\/([^"']+)["']/gi)];
  if (scripts.filter(([, name]) => entry.test(name)).length !== 1) throw new Error('Expected one Expo index.ts web bundle');
  for (const name of queue) {
    const original = files.get(name).toString();
    const updated = name.endsWith('.css')
      ? relocateCSS(original, url => relocate(url, name))
      : relocateJS(original, name, url => relocate(url));
    if (updated !== original) include(name, Buffer.from(updated), true);
  }
  include('favicon.ico', read('favicon.ico'));
  for (const name of icons) include(name, readFileSync(join(root, 'assets', name)), true);

  // Mark direct HTML and manifest references with a content revision. This
  // also busts an old HTTP cache of the unpatched script with Metro's hash.
  const versioned = new Map();
  function link(name) {
    const url = './' + name + '?v=' + revision(files.get(name));
    versioned.set(name, url);
    return url;
  }
  const manifest = {
    name: web.name, short_name: web.shortName, lang: 'ar', dir: 'rtl',
    // Chromium resolves an explicit id against the origin. Inherit the
    // resolved start_url so different report directories get distinct IDs.
    scope: './', start_url: './index.html', display: 'standalone',
    theme_color: web.themeColor, background_color: web.backgroundColor,
    icons: icons.map((name, i) => ({
      src: link(name), type: 'image/png', sizes: i === 0 ? '192x192' : '512x512',
    })),
  };
  include('manifest.webmanifest', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'), true);
  if (!/^[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/.test(expo.version)) throw new Error('Invalid public version.');
  const head = `    <meta name="awtad-version" content="${expo.version}">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="${web.themeColor}">
    <meta name="color-scheme" content="light dark">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="${web.shortName}">
    <link rel="manifest" href="${link('manifest.webmanifest')}">
    <link rel="icon" href="${link('favicon.ico')}">
    <link rel="apple-touch-icon" href="${link('icon-192.png')}">`;

  html = html.replace(/<html\b[^>]*>/i, '<html lang="ar">')
    .replace(/\s*<meta\b[^>]*\bname=["'](?:viewport|theme-color)["'][^>]*>/gi, '')
    .replace(/\s*<link\b[^>]*\brel=["']icon["'][^>]*>/gi, '')
    .replace(/<noscript>[\s\S]*?<\/noscript>/i, '<noscript>يرجى تفعيل جافاسكربت لتشغيل أكاديمية أوتاد.</noscript>')
    .replace(/\b(src|href)=(["'])\.\/(_expo\/static\/[^"'?#]+\.(?:js|css))\2/g,
      (_, attr, quote, name) => attr + '=' + quote + link(name) + quote)
    .replace('</head>', '\n' + head + '\n  </head>')
    // The report publisher normalizes href/src before writing the page. Use
    // that relative spelling here so the final HTML bytes match the worker.
    .replace(/\b(src|href)=(["'])\.\//gi, '$1=$2')
    // Keep the entry inert until the startup check chooses which release to run.
    .replace(/\bsrc=(["'])(_expo\/static\/[^"'?]+\.js)\?v=[a-f0-9]+\1/g,
      (attr, quote, name) => attr + ' integrity="sha256-' + sha(files.get(name)) + '"' +
        (entry.test(name) ? ' type="application/x-awtad-entry"' : ''));
  if (!html.includes('type="application/x-awtad-entry"')) throw new Error('Could not defer the Expo web entry');

  const startup = scriptText(new URL('../../src/updates/startup.js', import.meta.url));
  const push = scriptText(new URL('push-worker.js', import.meta.url));
  const worker = scriptText(new URL('worker.js', import.meta.url)) + '\n{\n' + push + '\n}\n';
  const hashes = Object.fromEntries([...files].map(([name, data]) =>
    [versioned.get(name) ?? './' + name, 'sha256-' + sha(data)]));
  // Hash the inputs before inserting the release ID, then pin the final HTML
  // bytes in the worker. This avoids a self-referential digest.
  const release = revision(JSON.stringify([hashes, html, startup, worker]));
  const boot = '<script>((version) => {\n' + startup + '\n})("' + release + '");</script>';
  html = html.replace('</body>', () => '  ' + boot + '\n</body>');
  include('index.html', Buffer.from(html), true);
  hashes['./index.html'] = 'sha256-' + sha(files.get('index.html'));
  const inventory = JSON.stringify(hashes, null, 2);
  const script = `const RELEASE = "${release}";\nconst FILES = ${inventory};\n\n${worker}`;

  // Validate the complete graph before changing files. Publish only after the CLI succeeds.
  const parents = new Set([...moves.keys()].map(posix.dirname));
  for (const parent of parents) {
    if (lstatSync(join(directory, parent), { throwIfNoEntry: false })) throw new Error('Refusing to overwrite ' + parent);
  }
  for (const parent of parents) mkdirSync(join(directory, parent));
  for (const [path, source] of moves) renameSync(join(directory, source), join(directory, path));
  for (const [name, data] of changes) {
    writeFileSync(join(directory, name), data, { flag: queue.has(name) || name === 'index.html' ? 'w' : 'wx' });
  }
  writeFileSync(join(directory, 'awtad-sw.js'), script, { flag: 'wx' });
  return { release, hashes };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--dist')) {
    throw new Error('Usage: node tools/web/package.mjs [--dist .work/web-release/dist]');
  }
  const { release, hashes } = packageWeb(args[1]);
  console.log('Packaged Awtad ' + release + ' (' + Object.keys(hashes).length + ' offline files)');
}
