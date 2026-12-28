import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { demoRelease } from './installed.mjs';
import { packageWeb } from './package.mjs';
import { portablePage } from './portable.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const work = join(root, '.work/web-release');
const main = '_expo/static/js/web/index-' + 'a'.repeat(32) + '.js';
const chunk = '_expo/static/js/web/chunk-123.js';
const css = '_expo/static/css/screen.css';
const font = 'assets/node_modules/@expo-google-fonts/ibm-plex-sans-arabic/400Regular/IBMPlexSansArabic_400Regular.ttf';
const fontBytes = readFileSync(join(root, font.slice('assets/'.length)));
const image = 'assets/assets/icon.123.png';

function fixture(title = 'أكاديمية أوتاد') {
  mkdirSync(work, { recursive: true });
  const dir = join(mkdtempSync(join(work, 'fixture-')), 'dist');
  function put(path, data) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  put('metadata.json', '{"bundler":"metro"}');
  put('index.html', `<!DOCTYPE html><html lang="en" dir="rtl"><head><meta charset="utf-8">
    <title>${title}</title><meta name="viewport" content="user-scalable=no, maximum-scale=1">
    <link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/${css}"></head>
    <body><div id="root"></div><script src="/${main}" defer></script></body></html>`);
  put('favicon.ico', 'ico');
  put(main, `const font="/${font}", image={uri:'/${image}'}, chunk="/${chunk}";
    const legacy={httpServerLocation:'/assets/assets'};
    const sample="https://example.invalid/assets/image.png", api="/api/classes", sound='/assets/lesson.mp3';
    // "/assets/missing.png"
    const face=new FontFace('DemoFont','url('+font+')');
    document.fonts.add(face);
    face.load().then(()=>{document.querySelector('#root').textContent='أوتاد';});`);
  put(chunk, `const extra={uri:"/${image}"}`);
  put(css, `@font-face{font-family:DemoCSS;src:url('/${font}');}`);
  put(font, fontBytes);
  put(image, readFileSync(join(root, 'assets/icon-192.png')));
  put('assets/lesson.mp3', 'audio');
  put('assets/private.png', 'unreferenced image');
  put('users.json', 'private');
  return { dir, put, read: name => readFileSync(join(dir, name), 'utf8') };
}

test('nested export rewrites local references and limits the offline inventory', () => {
  const { dir, read } = fixture();
  const { hashes } = packageWeb(dir);
  const html = read('index.html');
  assert.match(html, /<html lang="ar">/);
  assert.match(html, /viewport-fit=cover/);
  assert.doesNotMatch(html, /dir="rtl"|maximum-scale|user-scalable|(?:src|href)="\//);
  assert.ok(html.includes('src="' + main + '?v='));
  assert.ok(html.includes('integrity="sha256-' + createHash('sha256').update(read(main)).digest('base64') + '"'));
  assert.match(html, /<script src="_expo\/[^"]+" integrity="sha256-[^"]+" type="application\/x-awtad-entry" defer><\/script>/);
  assert.ok(html.includes('window.awtadUpdates'));
  assert.doesNotMatch(html, /\r\n/);
  const worker = read('awtad-sw.js');
  assert.doesNotMatch(worker, /\r\n/);
  assert.match(worker, /addEventListener\('notificationclick'/);
  assert.doesNotMatch(worker, /importScripts\(|\beval\(/);
  assert.ok(html.includes(worker.match(/^const RELEASE = "([a-f0-9]+)"/)[1]));
  const published = Object.keys(hashes).find(url => url.endsWith('.ttf'));
  assert.match(published, /^\.\/assets\/pkg-[a-f0-9]{20}\/IBMPlexSansArabic_400Regular\.ttf$/);
  assert.ok(read(main).includes(published));
  assert.deepEqual(readFileSync(join(dir, published)), fontBytes);
  assert.ok(!existsSync(join(dir, font)));
  assert.ok(read(main).includes('./' + image));
  assert.ok(read(main).includes('./' + chunk));
  assert.ok(read(main).includes('httpServerLocation:"./assets/assets"'));
  assert.ok(read(chunk).includes('./' + image));
  assert.ok(read(css).includes('../../../' + published.slice(2)));
  assert.ok(read(main).includes('https://example.invalid/assets/image.png'));
  assert.ok(read(main).includes('"/api/classes"'));
  assert.ok(read(main).includes('./assets/lesson.mp3'));
  for (const file of [image, chunk]) assert.ok(hashes['./' + file]);
  assert.doesNotMatch(JSON.stringify(hashes), /node_modules|users|private|mp3|api|metadata/);
  const {expo} = JSON.parse(readFileSync(join(root,'app.json'),'utf8'));
  assert.ok(read('index.html').includes('<meta name="awtad-version" content="' + expo.version + '">'));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.id, undefined);
  assert.deepEqual(manifest.icons.map(icon => icon.sizes), ['192x192', '512x512']);
  for (const icon of manifest.icons) assert.ok(hashes[icon.src]);
  assert.throws(() => packageWeb(dir), /fresh Awtad/);
  console.log('Packaged font fixture:', dir);
});

test('installed checks accept the staged entry and the portable file runs without the startup worker', () => {
  const { dir, read, put } = fixture();
  put('index.html', read('index.html').replace(/<link rel="stylesheet"[^>]*>/, ''));
  const fonts = [1, 2, 3, 4].map(id => '/assets/font-' + id + '.ttf');
  for (const file of fonts) put(file.slice(1), 'font fixture');
  put(main, 'const api="".trim().replace(/\\/+$/,"");call("google/challenge");call("google/verify");\n' +
    'const fonts=' + JSON.stringify(fonts));
  const { release } = packageWeb(dir);
  assert.equal(demoRelease('https://school.invalid/demo/index.html', dir).release, release);
  const html = portablePage(dir);
  assert.doesNotMatch(html, /application\/x-awtad-entry|awtadUpdates|serviceWorker|manifest\.webmanifest/);
  const scripts = [...html.matchAll(/<script defer src="data:text\/javascript;charset=utf-8;base64,([^"]+)"/g)];
  assert.equal(scripts.length, 1);
  const embedded = Buffer.from(scripts[0][1], 'base64').toString();
  assert.equal(embedded.match(/data:font\/ttf;base64,/g).length, 4);
  assert.ok(!embedded.includes('./assets/'));
});

test('report links survive folder filtering and URL normalization with their original integrity', () => {
  const { dir, read, put } = fixture();
  const other = 'assets/node_modules/other/node_modules/demo/' + posix.basename(font);
  put(other, 'distinct bytes');
  put(chunk, read(chunk) + ';const other="./' + other + '", prefix="/' + posix.dirname(other) + '";');
  put('index.html', read('index.html').replace('</head>', '<style>body{background:url(/' + image + ')}</style></head>'));
  const { hashes } = packageWeb(dir);
  const worker = read('awtad-sw.js');
  assert.deepEqual(JSON.parse(worker.match(/const FILES = (\{[\s\S]*?\n\});/)[1]), hashes);
  const base = 'https://awtad.invalid/nested/2026-12-26-awtad/';
  const inventory = new Map();
  for (const [url, hash] of Object.entries(hashes)) {
    const [file, version] = url.split('?v=');
    assert.ok(!file.split('/').includes('node_modules'));
    const bytes = readFileSync(join(dir, file));
    const digest = createHash('sha256').update(bytes).digest();
    assert.equal(hash, 'sha256-' + digest.toString('base64'));
    if (version) assert.equal(version, digest.toString('hex').slice(0, 20));
    inventory.set(new URL(url, base).href, bytes);
  }
  // Some publishing tools rewrite src/href and CSS urls using a quoted relative path.
  const html = read('index.html');
  const links = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.equal(links.length, 5);
  function verifyLink(page, url) {
    const target = new URL(url, base + page);
    assert.ok(inventory.has(target.href), url);
    const name = decodeURIComponent(target.href.slice(base.length).split('?')[0]);
    const canonical = posix.relative(posix.dirname(page), name).split('/').map(encodeURIComponent).join('/');
    assert.equal(url, canonical + target.search);
  }
  for (const link of links) verifyLink('index.html', link);
  verifyLink('index.html', html.match(/background:url\(([^)]+)\)/)[1]);
  verifyLink(css, read(css).match(/url\('([^']+)'\)/)[1]);
  const fonts = [...inventory.keys()].filter(url => url.endsWith('.ttf'));
  assert.equal(fonts.length, 2);
  const moved = read(chunk).match(/other="([^"]+)"/)[1];
  assert.equal(inventory.get(new URL(moved, base).href).toString(), 'distinct bytes');
  assert.ok(read(chunk).includes('prefix="' + posix.dirname(moved) + '"'));
});

test('dependency paths cannot overwrite an existing folder or bypass validation', () => {
  const { dir, read, put } = fixture();
  const original = read(main);
  const id = createHash('sha256').update(posix.dirname(font)).digest('hex').slice(0, 20);
  const conflict = 'assets/pkg-' + id + '/owned.png';
  put(conflict, 'owned');
  assert.throws(() => packageWeb(dir), /Refusing to overwrite/);
  assert.equal(read(conflict), 'owned');
  assert.equal(read(main), original);
  assert.deepEqual(readFileSync(join(dir, font)), fontBytes);
  const alias = 'assets/pkg-' + id + '/' + posix.basename(font);
  put(alias, 'owned');
  put(main, 'const collision="/' + alias + '";' + original);
  assert.throws(() => packageWeb(dir), /Conflicting asset path/);
  assert.equal(read(alias), 'owned');
  put(main, original);
  put(chunk, 'const bad="/assets/node_modules/%2e%2e/private.png"');
  assert.throws(() => packageWeb(dir), /Unsafe export path/);
  assert.deepEqual(readFileSync(join(dir, font)), fontBytes);
});

test('release is reproducible and responds to changes in file contents', () => {
  const a = fixture(), b = fixture(), c = fixture();
  c.put(image, 'new image bytes');
  const { release } = packageWeb(a.dir);
  assert.equal(packageWeb(b.dir).release, release);
  assert.notEqual(packageWeb(c.dir).release, release);
});

test('invalid inputs fail before any rewriting', () => {
  assert.throws(() => packageWeb('src'), /Expected dist/);
  const other = fixture('Different app');
  assert.throws(() => packageWeb(other.dir), /fresh Awtad/);
  const existing = fixture();
  existing.put('awtad-sw.js', 'owned');
  assert.throws(() => packageWeb(existing.dir), /Refusing to overwrite/);
  assert.equal(existing.read('awtad-sw.js'), 'owned');
  const broken = fixture();
  const original = broken.read(main);
  broken.put(chunk, 'const missing="/assets/no-such-file.png"');
  assert.throws(() => packageWeb(broken.dir), /no-such-file/);
  assert.equal(broken.read(main), original);
  assert.ok(broken.read('index.html').includes('src="/' + main));
  broken.put(chunk, 'const bad="/assets/../../wrong.png"');
  assert.throws(() => packageWeb(broken.dir), /Unsafe export path/);
});
