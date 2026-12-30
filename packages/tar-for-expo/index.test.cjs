const assert = require('node:assert/strict')
const { createReadStream, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { test } = require('node:test')
const { create } = require('tar-modern')
const { extract } = require('.')

test('Expo can stream a template, rename its files and strip the top folder', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'awtad-tar-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  mkdirSync(join(dir, 'package', 'HelloWorld'), { recursive: true })
  writeFileSync(join(dir, 'package', 'gitignore'), 'x')
  writeFileSync(join(dir, 'package', 'skip.txt'), 'x')
  const large = Buffer.alloc(3 * 1024 * 1024, 7)
  writeFileSync(join(dir, 'package', 'HelloWorld', 'large.bin'), large)
  const file = join(dir, 'a.tgz')
  await create({ gzip: true, file, cwd: dir }, ['package'])
  // The same options as extractNpmTarballAsync in @expo/cli.
  const options = cwd => ({ cwd, strip: 1, filter: path => !path.endsWith('skip.txt'), onentry(entry) {
    entry.path = entry.path.replace('HelloWorld', 'Awtad').replace(/gitignore$/, '.gitignore')
  } })
  const out = join(dir, 'out'), direct = join(dir, 'direct')
  mkdirSync(out); mkdirSync(direct)
  await pipeline(createReadStream(file), extract(options(out), []))
  await extract({ ...options(direct), file })
  for (const target of [out, direct]) {
    assert.deepEqual(readdirSync(target).sort(), ['.gitignore', 'Awtad'])
    assert.ok(readFileSync(join(target, 'Awtad', 'large.bin')).equals(large))
  }
  await assert.rejects(pipeline(Readable.from([Buffer.alloc(2048, 1)]), extract({ cwd: join(dir, 'missing') }, [])))
})

test('the Expo CLI in this project resolves to the adapter', () => {
  const cli = require.resolve('@expo/cli/package.json', { paths: [require.resolve('expo/package.json')] })
  assert.equal(require(require.resolve('tar', { paths: [cli] })).extract, extract)
})
