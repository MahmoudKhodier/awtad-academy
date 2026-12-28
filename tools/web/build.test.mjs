import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildWeb, webInputs } from './build.mjs';

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const work = join(root, '.work', 'web-release');
const api = 'https://school.invalid';
const main = '_expo/static/js/web/index-' + 'a'.repeat(32) + '.js';

function fixture(t) {
  t.mock.method(console, 'log', () => {});
  mkdirSync(work, { recursive: true });
  assert.equal(realpathSync(work), work);
  const dir = mkdtempSync(join(work, 'test-'));
  const dist = join(dir, 'dist');
  const args = ['--dist', relative(root, dist).replaceAll('/', '\\')];
  const temps = new Set();
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const temp of temps) {
      assert.ok(!existsSync(temp));
      assert.equal(readFileSync(temp + '.log', 'utf8'), 'synthetic export');
      unlinkSync(temp + '.log');
    }
  });

  // Stand in for the one Expo process. The release command runs the actual packager.
  function exportFixture(expected, inline = expected, result) {
    return (exe, argv, { cwd, env, windowsHide, stdio }) => {
      assert.equal(exe, process.execPath);
      assert.equal(cwd, root);
      assert.equal(windowsHide, true);
      assert.deepEqual(argv.slice(0, 5), ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--max-workers']);
      assert.equal(argv.at(-2), '--output-dir');
      assert.equal(stdio[1], stdio[2]);
      writeFileSync(stdio[1], 'synthetic export');
      assert.equal(env.TMP, env.TEMP);
      assert.equal(env.TMP, env.TMPDIR);
      assert.equal(dirname(env.TMP), work);
      assert.ok(!temps.has(env.TMP));
      temps.add(env.TMP);
      assert.equal(env.NODE_ENV, 'production');
      assert.equal(env.EXPO_NO_DOTENV, '1');
      assert.equal(env.EXPO_NO_CLIENT_ENV_VARS, '0');
      assert.equal(env.EXPO_PUBLIC_AWTAD_API, expected);
      assert.ok(!JSON.stringify(env).includes('private-fixture'));
      if (result) return result;
      const stage = join(root, argv.at(-1));
      assert.equal(stage, join(env.TMP, 'dist'));
      mkdirSync(dirname(join(stage, main)), { recursive: true });
      writeFileSync(join(stage, 'metadata.json'), '{"bundler":"metro"}');
      writeFileSync(join(stage, 'favicon.ico'), 'ico');
      writeFileSync(join(stage, 'index.html'), '<html><head><title>أكاديمية أوتاد</title></head>' +
        '<body><div id="root"></div><script src="/' + main + '"></script></body></html>');
      writeFileSync(join(stage, main), 'const unrelated="' + expected + '";\n' +
        'const u=' + (inline === null ? 'process.env.EXPO_PUBLIC_AWTAD_API' : JSON.stringify(inline)) +
        '.trim().replace(/\\/+$/,""),d=!u;call("google/challenge");call("google/verify");');
      return { status: 0 };
    };
  }
  return { dir, dist, args, exportFixture };
}

test('demo, two schools and demo again use private caches and packaged, versioned output', t => {
  const { args, dist, exportFixture } = fixture(t);
  const releases = [];
  for (const origin of ['', api, 'https://second.invalid:8443', '']) {
    const env = {
      AWTAD_GOOGLE_CLIENT_ID: 'private-fixture', EXPO_PUBLIC_OTHER: 'private-fixture',
      Temp: 'private-fixture', Tmp: 'private-fixture', NODE_OPTIONS: 'private-fixture',
      NODE_ENV: 'development', EXPO_NO_DOTENV: '0', EXPO_NO_CLIENT_ENV_VARS: '1',
    };
    if (origin) env.EXPO_PUBLIC_AWTAD_API = origin + '/';
    const mode = origin === api ? [] : [origin ? '--connected' : '--demo'];
    buildWeb([...mode, ...args], env, exportFixture(origin));
    assert.ok(readFileSync(join(dist, 'index.html'), 'utf8').includes('src="' + main + '?v='));
    const sw = readFileSync(join(dist, 'awtad-sw.js'), 'utf8');
    assert.ok(sw.includes('./manifest.webmanifest?v='));
    const record = JSON.parse(readFileSync(dist + '.provenance.json'));
    assert.equal(record.mode, origin ? 'connected' : 'demo');
    assert.equal(record.inputsSha256, webInputs());
    assert.equal(sw.split('\n')[0], 'const RELEASE = "' + record.release + '";');
    assert.deepEqual(Object.keys(record.files).sort(), [
      'index.html', 'metadata.json', main, 'awtad-sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'favicon.ico',
    ].sort());
    for (const [name, digest] of Object.entries(record.files)) {
      assert.equal(digest, hash('sha256', readFileSync(join(dist, name))));
    }
    assert.ok(!JSON.stringify(record).includes('invalid'));
    releases.push(sw.split('\n')[0]);
  }
  assert.equal(new Set(releases).size, 3);
  assert.equal(releases[0], releases[3]);
});

test('unsafe or contradictory inputs fail before Expo without echoing values', t => {
  const { dir, args } = fixture(t);
  for (const value of [' ', '/', 'http://school.invalid', 'https://x:secret@school.invalid',
    api + '/api', api + '/..', api + '?secret', api + '#secret', api + '\\', 'not an origin']) {
    assert.throws(() => buildWeb(args, { EXPO_PUBLIC_AWTAD_API: value }, assert.fail),
      error => /bare HTTPS/.test(error.message) && !error.message.includes('secret'));
  }
  assert.throws(() => buildWeb(['--connected', ...args], {}, assert.fail), /require EXPO_PUBLIC/);
  assert.throws(() => buildWeb(['--demo', ...args], { EXPO_PUBLIC_AWTAD_API: api }, assert.fail), /Unset/);
  for (const path of ['src', '.work/web-release/../dist', 'D:\\dist', '\\\\host\\dist']) {
    assert.throws(() => buildWeb(['--demo', '--dist', path], {}, assert.fail), /Usage/);
  }
  const link = join(dir, 'redirect');
  const other = join(dir, 'other');
  mkdirSync(other);
  symlinkSync(other, link, 'junction');
  assert.throws(() => buildWeb(['--demo', '--dist', relative(root, join(link, 'dist'))], {}, assert.fail), /redirected/);
  unlinkSync(link);
});

test('web inputs track new app modules and data but ignore tests, native-only code and notes', t => {
  const { dir } = fixture(t);
  const policy = readFileSync(join(root, 'tools/web/inputs.json'));
  const write = (name, data) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), data);
  };
  const { files, trees } = JSON.parse(policy);
  for (const name of files) write(name, name);
  for (const tree of trees) mkdirSync(join(dir, tree), { recursive: true });
  write('tools/web/inputs.json', policy);
  const before = webInputs(dir);
  for (const name of ['src/a.test.ts', 'src/a.native.ts', 'src/tests/example.ts', 'packages/quran/README.md',
    'packages/quran/.work/example.json', 'tools/web/build.test.mjs']) write(name, 'test');
  assert.equal(webInputs(dir), before);
  for (const name of ['src/new.web.ts', 'src/seed.ts', 'packages/quran/data/example.json', 'assets/new.png']) {
    write(name, 'content');
    assert.notEqual(webInputs(dir), before);
    unlinkSync(join(dir, name));
  }
});

test('stale or unresolved API and process errors preserve the previous release', t => {
  const { dist, args, exportFixture } = fixture(t);
  mkdirSync(dist);
  writeFileSync(join(dist, 'index.html'), 'previous');
  writeFileSync(dist + '.provenance.json', 'previous record');
  for (const [expected, inline] of [[api, ''], [api, 'https://other.invalid'], ['', api], ['', null]]) {
    const mode = expected ? '--connected' : '--demo';
    assert.throws(() => buildWeb([mode, ...args], { EXPO_PUBLIC_AWTAD_API: expected },
      exportFixture(expected, inline)), /Cannot verify/);
  }
  for (const result of [{ status: 3 }, { signal: 'SIGTERM', status: null }, { error: { code: 'ENOENT' } }]) {
    assert.throws(() => buildWeb(['--demo', ...args], {}, exportFixture('', '', result)), /Expo export failed.*\.log/);
  }
  assert.equal(readFileSync(join(dist, 'index.html'), 'utf8'), 'previous');
  assert.equal(readFileSync(dist + '.provenance.json', 'utf8'), 'previous record');
});
