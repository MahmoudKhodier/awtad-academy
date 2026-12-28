import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import {
  closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkIcons } from './icons.mjs';
import { packageWeb } from './package.mjs';

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const work = join(root, '.work', 'web-release');

// The handover independently applies this inventory to the reviewed Git tree.
// Hash checkout bytes, including the line endings actually seen by Metro.
export function webInputs(base = root) {
  const { files, trees, skip, exclude } = JSON.parse(readFileSync(join(base, 'tools/web/inputs.json')));
  const ignored = new RegExp(exclude);
  function visit(folder) {
    const path = join(base, folder);
    if (!lstatSync(path).isDirectory()) throw new Error('Unexpected web input directory: ' + folder);
    for (const item of readdirSync(path, { withFileTypes: true })) {
      if (item.name.startsWith('.') || skip.includes(item.name)) continue;
      const name = folder + '/' + item.name;
      if (item.isDirectory()) visit(name);
      else if (!ignored.test(item.name)) files.push(name);
    }
  }
  for (const tree of trees) visit(tree);
  const inventory = files.sort().map(name => {
    const path = join(base, name);
    if (!lstatSync(path).isFile()) throw new Error('Unexpected web input: ' + name);
    return hash('sha256', readFileSync(path)) + '  ' + name + '\n';
  });
  return hash('sha256', inventory.join(''));
}

export function webRecord(directory, { release, hashes }, mode, inputsSha256) {
  const files = {};
  const names = Object.keys(hashes).map(url => url.slice(2).split('?')[0]);
  for (const name of [...names, 'awtad-sw.js', 'metadata.json'].sort()) {
    files[name] = hash('sha256', readFileSync(join(directory, name)));
  }
  return JSON.stringify({ schema: 1, mode, inputsSha256, release, files }, null, 2) + '\n';
}

function originFor(value, mode) {
  if (value === undefined || value === '') {
    if (mode === '--connected') throw new Error('Connected builds require EXPO_PUBLIC_AWTAD_API.');
    if (!mode && ['.env', '.env.local', '.env.production', '.env.production.local'].some(name => existsSync(join(root, name)))) {
      throw new Error('Release builds ignore dotenv. Set EXPO_PUBLIC_AWTAD_API in the build environment or select --demo.');
    }
    return '';
  }
  if (mode === '--demo') throw new Error('Unset EXPO_PUBLIC_AWTAD_API before building the demo.');
  // Mirror client.ts. Reject paths, credentials and query strings even when URL would normalize them away.
  const url = URL.canParse(value) && new URL(value);
  if (!url || !/^https?:\/\/[^\\/?#@\s%]+\/?$/i.test(value) || !/^[\w.:[\]-]+$/.test(url.host) ||
      (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('EXPO_PUBLIC_AWTAD_API must be a bare HTTPS origin. HTTP is allowed only on loopback.');
  }
  return url.origin;
}

function exportEnv(env, api, temp) {
  // Pass only OS settings, never school configuration, credentials or unrelated public variables.
  const os = /^(path|pathext|systemroot|windir|comspec|userprofile|appdata|localappdata|home|lang|lc_all)$/i;
  return {
    ...Object.fromEntries(Object.entries(env).filter(([name]) => os.test(name))),
    TEMP: temp, TMP: temp, TMPDIR: temp, NODE_ENV: 'production', BABEL_ENV: 'production', CI: '1',
    EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', EXPO_NO_DOTENV: '1',
    EXPO_NO_CLIENT_ENV_VARS: '0', EXPO_PUBLIC_AWTAD_API: api, AWTAD_WEB_RELEASE: '1',
  };
}

function verifyClient(directory, hashes, api) {
  const entry = Object.keys(hashes).find(key => /^\.\/_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js\?v=/.test(key));
  if (!entry) throw new Error('Missing packaged web entry.');
  const code = readFileSync(join(directory, entry.split('?')[0]), 'utf8');
  // SDK 54 emits one line per Metro module. Check the actual baseUrl initializer in
  // client.ts, including the empty demo literal. A matching URL elsewhere proves nothing.
  const clients = code.split('\n').filter(line => line.includes('google/challenge') && line.includes('google/verify'));
  const origins = [...(clients[0] || '').matchAll(/(["'])([^"']*)\1\.trim\(\)\.replace\(\/\\\/\+\$\/,/g)];
  if (clients.length !== 1 || origins.length !== 1 || origins[0][2] !== api || code.includes('EXPO_PUBLIC_AWTAD_API')) {
    throw new Error('Cannot verify the requested API in the packaged client. Check client.ts and the Expo transform.');
  }
}

function ensureDirectory(path) {
  mkdirSync(path, { recursive: true });
  if (realpathSync(path) !== path) throw new Error('Refusing a redirected web build directory.');
}

export function buildWeb(args, env, run = spawnSync) {
  const mode = ['--demo', '--connected'].includes(args[0]) ? args[0] : undefined;
  const rest = mode ? args.slice(1) : args;
  const output = rest.length ? rest[1]?.replaceAll('\\', '/') : 'dist';
  if ((rest.length && (rest.length !== 2 || rest[0] !== '--dist')) ||
      !/^(?:\.work\/web-release\/(?:[\w-]+\/)*)?dist$/.test(output)) {
    throw new Error('Usage: node tools/web/build.mjs [--demo | --connected] [--dist .work/web-release/dist]');
  }
  const api = originFor(env.EXPO_PUBLIC_AWTAD_API, mode);
  const label = api ? 'connected' : 'demo';
  const target = join(root, output);
  ensureDirectory(join(root, '.work'));
  ensureDirectory(work);
  let parent = work;
  for (const part of output.split('/').slice(2, -1)) {
    parent = join(parent, part);
    ensureDirectory(parent);
  }
  const existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || realpathSync(target) !== target)) {
    throw new Error('Refusing to replace a file or redirected web output.');
  }
  const record = output === 'dist' ? join(root, 'artifacts', 'Awtad-web.provenance.json') : target + '.provenance.json';
  ensureDirectory(dirname(record));
  const info = lstatSync(record, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Refusing redirected web provenance.');

  // Expo removes its output directory. Export privately and keep the previous
  // release intact until packaging and the configuration check have succeeded.
  const inputs = webInputs();
  checkIcons();
  const temp = mkdtempSync(join(work, 'build-'));
  const stage = join(temp, 'dist');
  const log = temp + '.log';
  const previous = temp + '-previous';
  const cleanup = { recursive: true, force: true, maxRetries: 3 };
  try {
    console.log('Building Awtad web (' + label + '). Expo log: ' + log);
    const fd = openSync(log, 'wx');
    try {
      const result = run(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'web',
        '--max-workers', '1', '--output-dir', relative(root, stage).replaceAll('\\', '/')], {
        cwd: root, windowsHide: true, stdio: ['ignore', fd, fd], env: exportEnv(env, api, temp),
      });
      if (result.error || result.status !== 0) {
        throw new Error('Expo export failed (' + (result.error?.code || result.signal || result.status) + '). See ' + log);
      }
    } finally { closeSync(fd); }
    const { release, hashes } = packageWeb(stage);
    verifyClient(stage, hashes, api);
    if (inputs !== webInputs()) throw new Error('Web inputs changed during export. Rebuild the web release.');
    const stagedRecord = join(temp, 'provenance.json');
    writeFileSync(stagedRecord, webRecord(stage, { release, hashes }, label, inputs), { flag: 'wx' });
    if (existing) renameSync(target, previous);
    try {
      renameSync(stage, target);
      try { renameSync(stagedRecord, record); }
      catch (error) {
        renameSync(target, stage);
        throw error;
      }
    } catch (error) {
      if (existing) renameSync(previous, target);
      throw error;
    }
    if (existing) rmSync(previous, cleanup);
    console.log('Packaged Awtad ' + release + ' (' + label + ', ' + Object.keys(hashes).length + ' offline files) in ' + output);
  } finally {
    rmSync(temp, cleanup);
  }
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  try { buildWeb(process.argv.slice(2), process.env); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
