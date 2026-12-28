import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { constants, copyFileSync, mkdirSync, mkdtempDisposableSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { login, provision, unlink } from './auth.ts'
import { EmailLogin, matchGuardian, setGuardianEmail } from './email.ts'
import { Store } from './store.ts'

function checkSnapshot(path: string, revision: number) {
  // Validate the independent copy before any schema migration.
  using db = new DatabaseSync(path, {readOnly:true})
  assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(db.prepare('SELECT revision FROM academy WHERE singleton=1').get()?.revision, revision)
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get()?.n, 0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM email_challenges').get()?.n, 0)
}

test('a standalone backup restores committed WAL data and guardian access without pending sign-ins', async () => {
  const project = resolve(import.meta.dirname, '..')
  const root = join(project, '.work', 'recovery-qa')
  mkdirSync(root, {recursive:true})
  using run = mkdtempDisposableSync(join(root, 'run-'))
  const sourcePath = join(run.path, 'source.sqlite')
  const backup = join(run.path, 'backup.sqlite')
  const destination = join(run.path, 'restored.sqlite')
  const source = new Store(sourcePath, {create:true})
  try {
    // Keep all subsequent commits in the WAL until the real backup CLI runs.
    source.db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA wal_autocheckpoint=0')
    source.transaction(() => {
      source.write({collection:'people', record:{id:'t1', name:'Teacher', nameEn:'', role:'teacher', active:true}})
      source.write({collection:'students', record:{id:'s1', teacherId:'t1', name:'طالب', nameEn:'', code:'child',
        activity:'online', email:'', level:'', branch:''}})
      source.bump()
    })
    const parent = {id:'p1', role:'parent' as const, code:'guardian', name:'Guardian', studentIds:['s1']}
    const credentials = {role:parent.role, code:parent.code, password:randomBytes(24).toString('hex')}
    await provision(source, parent, credentials.password)
    const email = 'guardian@example.test'
    setGuardianEmail(source, 'p1', email)
    const {academy} = await login(source, credentials, 'offline')
    const mail = new EmailLogin(source, async () => {})
    mail.request({email, code:'child'}, 'offline')
    await nextTurn()
    const pending = source.db.prepare('SELECT count(*) AS n FROM email_challenges WHERE delivered=1')
    assert.equal(pending.get()?.n, 1)
    assert.ok(statSync(sourcePath + '-wal').size > 0)

    const result = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin.ts', 'backup', backup], {
      cwd:project, windowsHide:true, encoding:'utf8', timeout:30000,
      env:{AWTAD_DB:sourcePath, TEMP:run.path, TMP:run.path, TMPDIR:run.path},
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(pending.get()?.n, 1)
    unlink(source, 'p1', 's1') // A change made after backup must stay out of the restore.
    assert.equal(source.revision(), academy.revision + 1)

    copyFileSync(backup, destination, constants.COPYFILE_EXCL)
    checkSnapshot(destination, academy.revision)
    const restored = new Store(destination)
    try {
      assert.deepEqual(restored.read(), academy)
      assert.deepEqual(matchGuardian(restored, email, 'child'), {account:'p1', student:'s1'})
      const {actor} = await login(restored, credentials, 'offline')
      assert.deepEqual(actor.studentIds, ['s1'])
      assert.equal(source.isLinked('p1', 's1'), false)
    } finally { restored.close() }
  } finally { source.close() }
})
