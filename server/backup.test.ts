import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { backupSchool, finishBackupCopy, inspectBackup } from './backup.ts'
import { Store } from './store.ts'

const project = resolve(import.meta.dirname, '..')
function workspace() {
  const dir = join(project, '.work', 'recovery-qa')
  mkdirSync(dir, {recursive:true})
  return mkdtempDisposableSync(join(dir, 'backup-'))
}

test('only provisioning can initialize a fresh path and an empty restore is never initialized', () => {
  using dir = workspace()
  const db = join(dir.path, 'missing.sqlite')
  assert.throws(() => new Store(db), /Database missing/)
  assert.throws(() => inspectBackup(db), /Missing or empty/)
  assert.equal(existsSync(db), false)
  writeFileSync(db, '')
  for (const create of [false, true]) {
    assert.throws(() => new Store(db, {create}), /Empty or invalid/)
  }
  assert.throws(() => inspectBackup(db), /Missing or empty/)
  assert.equal(readFileSync(db).length, 0)
  assert.deepEqual(readdirSync(dir.path), ['missing.sqlite'])
})

test('refuse uninitialized, incomplete and unsupported schemas without writing to them', () => {
  using dir = workspace()
  const cases = [
    ['zero', 'CREATE TABLE other(n INTEGER)', /Unsupported or uninitialized/],
    ['future', 'PRAGMA user_version=999', /Unsupported or uninitialized/],
    ['table', 'DROP TABLE records', /Incomplete school database/],
    ['column', 'ALTER TABLE records RENAME COLUMN value TO old_value', /Incomplete school database/],
    ['email', 'DROP TABLE email_challenges', /Incomplete school database/],
    ['retries', 'ALTER TABLE registration_retries RENAME COLUMN receipt TO old_receipt', /Incomplete school database/],
    ['revision', 'DELETE FROM academy', /Missing or invalid school revision/],
  ] as const
  for (const [name, sql, expected] of cases) {
    const path = join(dir.path, name + '.sqlite')
    if (name !== 'zero') new Store(path, {create:true}).close()
    const db = new DatabaseSync(path)
    try { db.exec('PRAGMA journal_mode=DELETE; ' + sql) }
    finally { db.close() }
    const original = readFileSync(path)
    assert.throws(() => new Store(path), expected)
    assert.throws(() => new Store(path, {create:true}), expected)
    assert.throws(() => inspectBackup(path), expected)
    assert.deepEqual(readFileSync(path), original, name)
  }
})

test('repeated verification of a closed WAL-mode backup never creates side files', () => {
  using dir = workspace()
  const path = join(dir.path, 'نسخة #1 100%.sqlite')
  const store = new Store(path, {create:true})
  try {
    store.bump()
    assert.equal(store.db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal')
  } finally { store.close() }
  const original = readFileSync(path)
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.deepEqual(inspectBackup(path), {version:4, revision:1, accounts:0, students:0})
    assert.deepEqual(readdirSync(dir.path), ['نسخة #1 100%.sqlite'])
    assert.deepEqual(readFileSync(path), original)
  }
})

test('restores require primary keys, unique constraints and account relationships even with all columns present', async () => {
  using dir = workspace()
  const definitions = {
    records: 'collection TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL CHECK(json_valid(value))',
    limits: 'bucket TEXT NOT NULL, hits INTEGER NOT NULL, expires INTEGER NOT NULL',
    guardian_emails: 'account_id TEXT PRIMARY KEY REFERENCES accounts, address TEXT NOT NULL',
    guardians: 'account_id TEXT NOT NULL, student_id TEXT NOT NULL, PRIMARY KEY (account_id, student_id)',
  }
  for (const [table, fields] of Object.entries(definitions)) {
    const file = join(dir.path, table + '.sqlite')
    const dest = join(dir.path, 'copy-' + table + '.sqlite')
    const store = new Store(file, {create:true})
    try {
      store.db.exec('PRAGMA foreign_keys=OFF; DROP TABLE ' + table + '; CREATE TABLE ' + table + '(' + fields + ') STRICT')
      await assert.rejects(backupSchool(store, dest), /Incomplete school database/)
      assert.equal(existsSync(dest), false)
    } finally { store.close() }
    assert.throws(() => inspectBackup(file), /Incomplete school database/)
    assert.throws(() => new Store(file), /Incomplete school database/)
  }
})

test('a complete version-one database still migrates, preserving its revision and records', () => {
  using dir = workspace()
  const file = join(dir.path, 'v1.sqlite')
  const initial = new Store(file, {create:true})
  try {
    initial.write({collection:'people', record:{id:'t1', name:'Teacher', nameEn:'', role:'teacher', active:true}})
    initial.bump()
    initial.db.exec('DROP TABLE library_files; DROP TABLE email_challenges; DROP TABLE guardian_emails; PRAGMA user_version=1')
  } finally { initial.close() }
  assert.throws(() => inspectBackup(file), /current schema/)
  const migrated = new Store(file)
  try {
    assert.equal(migrated.revision(), 1)
    assert.equal(migrated.read().people[0].id, 't1')
    assert.equal(migrated.db.prepare('PRAGMA user_version').get()?.user_version, 4)
    assert.equal(migrated.db.prepare('SELECT * FROM guardian_emails').get(), undefined)
  } finally { migrated.close() }
})

test('provisioning, backup and verification leave all orphaned SQLite side files intact', async () => {
  using dir = workspace()
  const store = new Store(':memory:')
  try {
    for (const suffix of ['-wal', '-shm', '-journal']) {
      const file = join(dir.path, 'target' + suffix + '.sqlite')
      writeFileSync(file + suffix, 'preserve this synthetic side file')
      assert.throws(() => new Store(file, {create:true}), /side files/)
      await assert.rejects(backupSchool(store, file), /side files/)
      assert.throws(() => inspectBackup(file), /side files/)
      assert.equal(existsSync(file), false)
      assert.equal(readFileSync(file + suffix, 'utf8'), 'preserve this synthetic side file')
    }
    assert.equal(store.db.prepare('SELECT * FROM audit').get(), undefined)
  } finally { store.close() }
})

test('an active reader prevents a partial checkpoint from being reported as a completed backup', () => {
  using dir = workspace()
  const path = join(dir.path, 'pinned.sqlite')
  const copy = new Store(path, {create:true})
  try {
    copy.db.exec('PRAGMA busy_timeout=10; PRAGMA wal_checkpoint(TRUNCATE)')
    {
      using reader = new DatabaseSync(path, {readOnly:true})
      reader.exec('BEGIN; SELECT * FROM academy')
      copy.bump()
      assert.throws(() => finishBackupCopy(copy), /Incomplete backup checkpoint/)
    }
    // SQLite can only detach the journal after all readers disconnect.
    finishBackupCopy(copy)
  } finally { copy.close() }
  assert.equal(inspectBackup(path).revision, 1)
})

test('verify-backup needs no school settings and returns only aggregate counts without changing the file', async () => {
  using dir = workspace()
  const path = join(dir.path, 'candidate.sqlite')
  const source = new Store(':memory:')
  try {
    source.write({collection:'students',record:{id:'s1',teacherId:'t1',name:'Private sample student',
      nameEn:'',code:'child',activity:'online',email:'',level:'',branch:''}})
    source.bump()
    await backupSchool(source, path)
  } finally { source.close() }
  const invoke = () => spawnSync(process.execPath, ['--import','tsx','server/admin.ts','verify-backup',path], {
    cwd:project, windowsHide:true, encoding:'utf8', timeout:30000,
    env:{TEMP:dir.path, TMP:dir.path, TMPDIR:dir.path},
  })
  const original = readFileSync(path)
  const ok = invoke()
  assert.ifError(ok.error)
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(ok.stdout.trim(), 'Backup checked. {"version":4,"revision":1,"accounts":0,"students":1}')
  assert.deepEqual(readFileSync(path), original)
  assert.equal(existsSync(path + '-wal'), false)
  for (const suffix of ['-shm', '-journal']) assert.equal(existsSync(path + suffix), false)
  writeFileSync(path, '')
  const bad = invoke()
  assert.ifError(bad.error)
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /empty backup/)
  assert.equal(readFileSync(path).length, 0)
})

test('a partial school fails verification before a backup filename is published', async () => {
  using dir = workspace()
  const file = join(dir.path, 'bad.sqlite')
  const store = new Store(':memory:')
  try {
    store.db.exec('DROP TABLE records')
    await assert.rejects(backupSchool(store, file), /Incomplete school database/)
    assert.deepEqual(readdirSync(dir.path), [])
    assert.equal(store.db.prepare('SELECT * FROM audit').get(), undefined)
  } finally { store.close() }
})

test('the verifier rejects a copy that retained sign-ins or has a broken account reference', () => {
  using dir = workspace()
  const path = join(dir.path, 'unsafe.sqlite')
  const store = new Store(path, {create:true})
  try {
    store.db.exec(`INSERT INTO accounts VALUES ('p1','parent','demo','Demo','sample',1);
      INSERT INTO sessions VALUES ('unused','p1',1);
      INSERT INTO guardian_emails VALUES ('p1','parent@example.test');
      INSERT INTO email_challenges VALUES ('p1','s1','test',X'00',1,1,1);
      PRAGMA journal_mode=DELETE`)
  } finally { store.close() }
  assert.throws(() => inspectBackup(path), /sign-in data/)
  {
    using db = new DatabaseSync(path)
    db.exec('DELETE FROM sessions')
  }
  assert.throws(() => inspectBackup(path), /sign-in data/)
  {
    using db = new DatabaseSync(path)
    db.exec("DELETE FROM email_challenges; PRAGMA foreign_keys=OFF; DELETE FROM accounts")
  }
  assert.throws(() => inspectBackup(path), /integrity check failed/)
})
