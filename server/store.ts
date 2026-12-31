import { guardianSchema } from './guardiansSchema.ts'
import { pushSchema } from './pushSchema.ts'
import { integrationSchema } from './integrationsSchema.ts'
import { closeSync, lstatSync, openSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Academy, Collection, Mutation } from '../src/core/types.ts'
import { check } from './errors.ts'

export function databasePath() {
  const path = process.env.AWTAD_DB
  check(path && isAbsolute(path), 'Set AWTAD_DB to an absolute path on a private local disk.')
  return path
}

// Both provisioning and the backup CLI must leave orphaned SQLite files alone.
export function checkStandalonePath(path: string) {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    check(!lstatSync(path + suffix, {throwIfNoEntry:false}),
      'Database side files exist. Restore or provision at a fresh path.')
  }
}

export function reserveDatabaseFile(path: string) {
  checkStandalonePath(path)
  closeSync(openSync(path, 'wx', 0o600))
}

export const schemaVersion = 4
const servicesSchema = guardianSchema + pushSchema + integrationSchema + 'PRAGMA user_version=4;'

// Added within v4, so existing v4 backups remain valid. Check their structure
// when present and install it when opening an older school for writing.
const retrySchema = `
  CREATE TABLE IF NOT EXISTS registration_retries (
    digest BLOB PRIMARY KEY, receipt TEXT NOT NULL, expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS registration_retries_by_expiry ON registration_retries(expires);
  CREATE TABLE IF NOT EXISTS account_activations (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, digest BLOB NOT NULL UNIQUE, expires INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS former_guardians (
    student_id TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, code TEXT NOT NULL,
    PRIMARY KEY (student_id, account_id, code)
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS former_guardian_number AFTER UPDATE OF code ON accounts WHEN NEW.role='parent' AND NEW.code<>OLD.code
  BEGIN
    INSERT OR IGNORE INTO former_guardians SELECT student_id,NEW.id,OLD.code FROM guardians WHERE account_id=NEW.id;
    DELETE FROM former_guardians WHERE account_id=NEW.id AND code=NEW.code
      AND student_id IN (SELECT student_id FROM guardians WHERE account_id=NEW.id);
  END;
  CREATE TRIGGER IF NOT EXISTS former_guardian_unlinked AFTER DELETE ON guardians
  BEGIN
    INSERT OR IGNORE INTO former_guardians SELECT OLD.student_id,id,code FROM accounts WHERE id=OLD.account_id;
  END;
  CREATE TRIGGER IF NOT EXISTS former_guardian_linked AFTER INSERT ON guardians
  BEGIN
    DELETE FROM former_guardians WHERE student_id=NEW.student_id AND code=(SELECT code FROM accounts WHERE id=NEW.account_id);
  END;
`
const optionalTables = ['registration_retries', 'account_activations', 'former_guardians',
  'trigger:former_guardian_number', 'trigger:former_guardian_unlinked', 'trigger:former_guardian_linked']

const schema = `
  CREATE TABLE academy (singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL) STRICT;
  INSERT INTO academy VALUES (1,0);
  CREATE TABLE records (
    collection TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL CHECK(json_valid(value)),
    PRIMARY KEY (collection, id)
  ) STRICT;
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('parent','teacher','coordinator','manager')),
    code TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), UNIQUE(role,code)
  ) STRICT;
  CREATE TABLE guardians (
    account_id TEXT NOT NULL REFERENCES accounts, student_id TEXT NOT NULL,
    PRIMARY KEY (account_id, student_id)
  ) STRICT;
  CREATE TABLE sessions (
    digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts, expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_account ON sessions(account_id);
  CREATE INDEX sessions_by_expiry ON sessions(expires);
  CREATE TABLE limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;
  CREATE INDEX limits_by_expiry ON limits(expires);
  CREATE TABLE audit (
    seq INTEGER PRIMARY KEY, time TEXT NOT NULL, actor TEXT, action TEXT NOT NULL,
    collection TEXT, target TEXT, revision INTEGER NOT NULL
  ) STRICT;
  PRAGMA user_version=1;
`

const emailSchema = `
  CREATE TABLE guardian_emails (
    account_id TEXT PRIMARY KEY REFERENCES accounts, address TEXT NOT NULL UNIQUE
  ) STRICT;
  CREATE TABLE email_challenges (
    account_id TEXT PRIMARY KEY REFERENCES guardian_emails ON DELETE CASCADE, student_id TEXT NOT NULL,
    nonce TEXT NOT NULL, digest BLOB NOT NULL, expires INTEGER NOT NULL,
    remaining INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  PRAGMA user_version=2;
`

const librarySchema = `
  CREATE TABLE library_files (
    id TEXT PRIMARY KEY, data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 20971520)
  ) STRICT;
  PRAGMA user_version=3;
`

// Compare structural metadata with the actual migrations, independent of SQL
// formatting and automatic index names. Matching field names alone would miss
// a lost primary key and let a restore fail at its first ON CONFLICT write.
function schoolLayout(db: DatabaseSync) {
  const tables = db.prepare(`SELECT name, wr, strict FROM pragma_table_list
    WHERE schema='main' AND type='table' AND name NOT GLOB 'sqlite_*'`).all()
  const columns = db.prepare('SELECT * FROM pragma_table_xinfo(?) ORDER BY cid')
  const unique = db.prepare(`SELECT name FROM pragma_index_list(?) WHERE "unique"=1 AND partial=0`)
  const key = db.prepare('SELECT name, coll FROM pragma_index_xinfo(?) WHERE key=1 ORDER BY seqno')
  const links = db.prepare('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq')
  const layout = new Map<string, string>()
  for (const {name, wr, strict} of tables) {
    const keys = unique.all(name).map(index => JSON.stringify(key.all(index.name))).sort()
    layout.set(String(name), JSON.stringify([wr, strict, columns.all(name), keys, links.all(name)]))
  }
  // A restored school must also revoke invites, pending proofs and reminder
  // consent when accounts change. These guarantees live in SQLite triggers.
  for (const {name,sql} of db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='trigger'").all()) {
    layout.set('trigger:' + name, String(sql).replace(/\s+/g, ' ').trim())
  }
  return layout
}

const layouts = new Map<number, Map<string, string>>()
function expectedLayout(version: 1 | 2 | 3 | 4) {
  let layout = layouts.get(version)
  if (!layout) {
    using reference = new DatabaseSync(':memory:')
    reference.exec(schema)
    if (version >= 2) reference.exec(emailSchema)
    if (version >= 3) reference.exec(librarySchema)
    if (version >= 4) reference.exec(servicesSchema)
    reference.exec(retrySchema)
    layout = schoolLayout(reference)
    layouts.set(version, layout)
  }
  return layout
}

export function validateSchool(db: DatabaseSync) {
  const version = db.prepare('PRAGMA user_version').get()!.user_version
  check(version === 1 || version === 2 || version === 3 || version === schemaVersion, 'Unsupported or uninitialized database. Check the backup before restoring.')
  const actual = schoolLayout(db)
  // A backup from before number history has none of these. A partial set means it was lost.
  const history = optionalTables.filter(name => name.includes('former_guardian'))
  check(history.every(name => actual.has(name)) || !history.some(name => actual.has(name)), 'Incomplete school database. Check the backup before restoring.')
  for (const [table, layout] of expectedLayout(version)) {
    if (optionalTables.includes(table) && !actual.has(table)) continue
    check(actual.get(table) === layout, 'Incomplete school database. Check the backup before restoring.')
  }
  const revision = db.prepare('SELECT revision FROM academy WHERE singleton=1').get()?.revision
  check(typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0,
    'Missing or invalid school revision. Check the backup before restoring.')
  return {version, revision}
}

export class Store {
  readonly db: DatabaseSync

  constructor(path: string, {create = false}: {create?: boolean} = {}) {
    // A zero-byte SQLite file passes integrity_check. Never turn an incomplete
    // restore into a new academy, even if the operator attempts provisioning.
    let initialize = path === ':memory:'
    if (!initialize) {
      const file = statSync(path, {throwIfNoEntry:false})
      if (file) {
        check(file.isFile() && file.size > 0, 'Empty or invalid database. Check the backup before restoring.')
      } else {
        check(create, 'Database missing. Provision the first manager before starting.')
        reserveDatabaseFile(path)
        initialize = true
      }
    }
    this.db = new DatabaseSync(path, { timeout: 5000, enableForeignKeyConstraints: true })
    try {
      if (!initialize) validateSchool(this.db)
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
      this.transaction(() => {
        const version = this.db.prepare('PRAGMA user_version').get()!.user_version
        if (version === 0) {
          check(initialize && !this.db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get(), 'Use a dedicated new database.')
          this.db.exec(schema)
        } else {
          check(version === 1 || version === 2 || version === 3 || version === schemaVersion, 'Unsupported schema version.')
          this.revision()
        }
        if (version === 0 || version === 1) this.db.exec(emailSchema)
        if (version === 0 || version === 1 || version === 2) this.db.exec(librarySchema)
        if (version !== schemaVersion) this.db.exec(servicesSchema)
        this.db.exec(retrySchema)
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  // Keep read, authorization, effects, audit and revision in one synchronous transaction.
  transaction<T>(run: () => T, write = true): T {
    this.db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = run()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  revision() {
    return Number(this.db.prepare('SELECT revision FROM academy WHERE singleton=1').get()!.revision)
  }

  bump() {
    this.db.exec('UPDATE academy SET revision=revision+1')
  }

  expireRegistrationRetries(now: number) {
    this.db.prepare('DELETE FROM registration_retries WHERE expires<=?').run(now)
  }

  read(): Academy {
    const data: Academy = {
      revision: this.revision(), students: [], people: [], lessons: [], evaluations: [], plan: [], entries: [],
      tickets: [], registrations: [], notices: [], work: [], progress: [], subscriptions: [],
    }
    for (const row of this.db.prepare('SELECT collection, value FROM records ORDER BY rowid').iterate()) {
      data[row.collection as Collection].push(JSON.parse(String(row.value)))
    }
    return data
  }

  write({collection, record}: Mutation) {
    this.db.prepare(`INSERT INTO records (collection,id,value) VALUES (?,?,?)
      ON CONFLICT(collection,id) DO UPDATE SET value=excluded.value`).run(collection, record.id, JSON.stringify(record))
  }

  audit(actor: string | null, action: string, collection: string | null = null, target: string | null = null) {
    this.db.prepare(`INSERT INTO audit(time,actor,action,collection,target,revision)
      SELECT ?,?,?,?, ?,revision FROM academy`).run(new Date().toISOString(), actor, action, collection, target)
  }

  link(account: string, student: string) {
    check(this.db.prepare("SELECT 1 FROM accounts WHERE id=? AND role='parent' AND enabled=1").get(account))
    check(this.db.prepare("SELECT 1 FROM records WHERE collection='students' AND id=?").get(student))
    check(!this.isLinked(account, student), 'Student is already linked.')
    this.db.prepare('INSERT INTO guardians VALUES(?,?)').run(account, student)
  }

  isLinked(account: string, student: string) {
    return !!this.db.prepare('SELECT 1 FROM guardians WHERE account_id=? AND student_id=?').get(account, student)
  }

  revoke(account: string) {
    this.db.prepare('DELETE FROM guardian_invites WHERE account_id=?').run(account)
    this.db.prepare('DELETE FROM account_activations WHERE account_id=?').run(account)
    this.db.prepare('DELETE FROM sessions WHERE account_id=?').run(account)
    this.db.prepare('DELETE FROM email_challenges WHERE account_id=?').run(account)
  }

  close() {
    this.db.close()
  }
}
