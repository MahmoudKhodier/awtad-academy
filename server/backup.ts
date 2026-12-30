import { schemaVersion } from './store.ts'
import { constants, copyFileSync, linkSync, lstatSync, mkdtempDisposableSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { check } from './errors.ts'
import { checkStandalonePath, reserveDatabaseFile, Store, validateSchool } from './store.ts'

// A recovery candidate must stand on its own. Open it without automatic
// schema creation or migration, and never print account or student records.
export function inspectBackup(path: string) {
  checkStandalonePath(path)
  const file = statSync(path, {throwIfNoEntry:false})
  check(file?.isFile() && file.size > 0, 'Missing or empty backup.')
  // Legacy snapshots can still carry WAL mode in the header. Even a read-only
  // SQLite connection would create -wal and -shm beside them. Only a detached
  // backup is safe to open as immutable, never a running school's database.
  using db = new DatabaseSync(pathToFileURL(path).href + '?immutable=1', {readOnly:true})
  const {version, revision} = validateSchool(db)
  check(version === schemaVersion, 'Use a backup with the current schema.')
  check(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
    !db.prepare('PRAGMA foreign_key_check').get(), 'Backup integrity check failed.')
  check(!db.prepare(`SELECT 1 FROM records AS r
    LEFT JOIN library_files AS f ON f.id=json_extract(r.value,'$.fields.fileKey')
    WHERE r.collection='entries' AND json_extract(r.value,'$.fields.fileKey') IS NOT NULL
      AND (f.id IS NULL OR CAST(length(f.data) AS TEXT) IS NOT json_extract(r.value,'$.fields.fileBytes')) LIMIT 1`).get(),
    'A referenced library file is missing or incomplete.')
  check(!db.prepare('SELECT 1 FROM sessions LIMIT 1').get() &&
    !db.prepare('SELECT 1 FROM email_challenges LIMIT 1').get(), 'Backup contains active sign-in data.')
  for (const table of ['guardian_invites','guardian_proofs','push_devices','push_jobs','push_reminders']) {
    check(!db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get(), 'Backup contains private actions or delivery data.')
  }
  // Backups made before activation codes existed do not have this table.
  check(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_activations'").get() ||
    !db.prepare('SELECT 1 FROM account_activations LIMIT 1').get(), 'Backup contains active sign-in data.')
  const accounts = Number(db.prepare('SELECT count(*) AS n FROM accounts').get()!.n)
  const students = Number(db.prepare("SELECT count(*) AS n FROM records WHERE collection='students'").get()!.n)
  checkStandalonePath(path)
  return {version, revision, accounts, students}
}

// Only ever run this on a newly created copy. A check of the live connection
// also sees unmerged WAL pages, so require a complete checkpoint before closing.
export function finishBackupCopy(copy: Store) {
  copy.transaction(() => copy.db.exec('DELETE FROM sessions; DELETE FROM email_challenges; DELETE FROM guardian_invites; DELETE FROM account_activations; DELETE FROM push_jobs; DELETE FROM push_reminders;'))
  const result = copy.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
  check(result?.busy === 0 && result.log === 0 && result.checkpointed === 0, 'Incomplete backup checkpoint.')
  check(copy.db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode === 'delete',
    'Cannot detach backup from its journal.')
}

export async function backupSchool(store: Store, destination: string) {
  checkStandalonePath(destination)
  check(!lstatSync(destination, {throwIfNoEntry:false}), 'Choose a new backup filename.')
  // Never expose an unprocessed copy at the operator's requested path.
  using scratch = mkdtempDisposableSync(join(dirname(destination), '.awtad-backup-'))
  const file = join(scratch.path, 'snapshot.sqlite')
  reserveDatabaseFile(file)
  await backup(store.db, file)
  const copy = new Store(file)
  try { finishBackupCopy(copy) }
  finally { copy.close() }
  const result = inspectBackup(file)
  checkStandalonePath(destination)
  try {
    // Same local volume. A hard link exposes the complete file in one step
    // and fails if another backup took the requested name in the meantime.
    linkSync(file, destination)
  } catch (error) {
    if (!['ENOTSUP','ENOSYS','EOPNOTSUPP','EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    copyFileSync(file, destination, constants.COPYFILE_EXCL)
    inspectBackup(destination)
  }
  store.audit(null, 'admin.backup')
  return result
}
