import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkIcons, iconBarrel, iconImports } from './icons.mjs';

test('the web barrel follows value imports, aliases and re-exports and preserves the license', () => {
  const names = iconImports('sample.tsx', `
    import type { LucideProps } from 'lucide-react-native';
    import { type LucideIcon, AlertCircle as Alert, CircleAlert } from 'lucide-react-native';
    export { AlarmCheck as EarlierName, type LucideProps } from 'lucide-react-native';
    import { ArrowUp } from './other';
  `);
  assert.deepEqual(names, ['AlertCircle', 'CircleAlert', 'AlarmCheck']);
  const source = iconBarrel(names);
  assert.equal(iconBarrel(['AlarmCheck', ...names.reverse()]), source);
  assert.ok(source.includes("export { default as AlertCircle, default as CircleAlert } from 'lucide-react-native/dist/esm/icons/circle-alert.js'"));
  assert.ok(source.includes("export { default as AlarmCheck } from 'lucide-react-native/dist/esm/icons/alarm-clock-check.js'"));
  const license = readFileSync(new URL('../../node_modules/lucide-react-native/LICENSE', import.meta.url), 'utf8');
  assert.ok(source.includes(license.replaceAll('\r\n', '\n').trimEnd()));
  checkIcons();
});

test('unsupported Lucide values and dynamic or namespace access fail before export', () => {
  for (const name of ['UnknownWebIcon', 'LucideIcon', 'icons']) {
    assert.throws(() => iconBarrel([name]), /Unknown Lucide icon export/);
  }
  for (const source of [
    "import * as Icons from 'lucide-react-native'",
    "import Icons from 'lucide-react-native'",
    "export * from 'lucide-react-native'",
    "const icons = require('lucide-react-native')",
    "const icons = await import('lucide-react-native')",
  ]) assert.throws(() => iconImports('sample.tsx', source), /named Lucide imports/);
});

test('only the dedicated web build selects UTF-8 and the bare Lucide alias, with separate cache keys', t => {
  const require = createRequire(import.meta.url);
  const config = require.resolve('../../metro.config.js');
  const original = process.env;
  t.after(() => {
    process.env = original;
    delete require.cache[config];
  });
  function load(flag, api = '') {
    process.env = { ...original, AWTAD_WEB_RELEASE: flag, EXPO_PUBLIC_AWTAD_API: api };
    delete require.cache[config];
    return require(config);
  }
  const normal = load(''), web = load('1'), connected = load('1', 'https://school.invalid');
  assert.equal(normal.transformer.minifierConfig.output.ascii_only, true);
  assert.equal(normal.resolver.resolveRequest, null);
  assert.deepEqual(web.transformer.minifierConfig, {
    ...normal.transformer.minifierConfig,
    output: { ...normal.transformer.minifierConfig.output, ascii_only: false },
  });
  assert.equal(new Set([normal.cacheVersion, web.cacheVersion, connected.cacheVersion]).size, 3);
  assert.equal(load('1').cacheVersion, web.cacheVersion);
  const context = { resolveRequest: (_, name, platform) => [name, platform] };
  const resolve = web.resolver.resolveRequest;
  assert.deepEqual(resolve(context, 'lucide-react-native', 'web'), {
    type: 'sourceFile', filePath: fileURLToPath(new URL('./icons.generated.js', import.meta.url)),
  });
  for (const [name, platform] of [['lucide-react-native', 'android'], ['lucide-react-native', 'ios'],
    ['lucide-react-native/dist/esm/icons/check.js', 'web'], ['react', 'web']]) {
    assert.deepEqual(resolve(context, name, platform), [name, platform]);
  }
});
