import type { Store } from './store.ts'

// A login that started before a change must not issue a session after it.
// The Google challenge deliberately does not look up the student or guardian.
// Keep only the last change per account, using one increasing database sequence.
function track(name: string, event: string, account: string) {
  return `
    CREATE TRIGGER IF NOT EXISTS guardian_stamp_${name} AFTER ${event}
    BEGIN
      DELETE FROM guardian_versions WHERE account_id=${account};
      INSERT INTO guardian_versions(account_id) VALUES(${account});
    END;
  `
}

export const guardianSchema = `
  CREATE TABLE IF NOT EXISTS guardian_versions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS guardian_invites (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES guardian_emails(account_id) ON DELETE CASCADE,
    anchor_id TEXT NOT NULL, student_id TEXT NOT NULL, student_code TEXT NOT NULL, expires INTEGER NOT NULL,
    FOREIGN KEY (account_id,anchor_id) REFERENCES guardians(account_id,student_id) ON DELETE CASCADE,
    UNIQUE(account_id,student_id), CHECK (student_id <> anchor_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS guardian_proofs (
    account_id TEXT PRIMARY KEY REFERENCES guardian_emails(account_id) ON DELETE CASCADE,
    session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
    invite_id TEXT REFERENCES guardian_invites(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('sibling','change-current','change-new')),
    nonce TEXT NOT NULL, digest BLOB NOT NULL, expires INTEGER NOT NULL,
    remaining INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0,
    CHECK ((purpose='sibling') = (invite_id IS NOT NULL))
  ) STRICT;
  ${track('email_added', 'INSERT ON guardian_emails', 'NEW.account_id')}
  ${track('email_removed', 'DELETE ON guardian_emails', 'OLD.account_id')}
  ${track('email_changed', 'UPDATE OF address ON guardian_emails', 'NEW.account_id')}
  ${track('link', 'INSERT ON guardians', 'NEW.account_id')}
  ${track('unlink', 'DELETE ON guardians', 'OLD.account_id')}
  ${track('account', 'UPDATE OF enabled,password_hash,role ON accounts', 'NEW.id')}
  CREATE TRIGGER IF NOT EXISTS guardian_expire_email AFTER UPDATE OF address ON guardian_emails
  BEGIN
    DELETE FROM guardian_proofs WHERE account_id=OLD.account_id;
    DELETE FROM guardian_invites WHERE account_id=OLD.account_id;
  END;
  CREATE TRIGGER IF NOT EXISTS guardian_expire_account AFTER UPDATE OF enabled,password_hash,role ON accounts
  BEGIN
    DELETE FROM guardian_invites WHERE account_id=OLD.id;
    DELETE FROM guardian_proofs WHERE account_id=OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS guardian_expire_link AFTER INSERT ON guardians
  BEGIN
    DELETE FROM guardian_invites WHERE account_id=NEW.account_id AND student_id=NEW.student_id;
  END;
  CREATE TRIGGER IF NOT EXISTS guardian_expire_student AFTER DELETE ON records WHEN OLD.collection='students'
  BEGIN
    DELETE FROM guardian_invites WHERE student_id=OLD.id OR anchor_id=OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS guardian_expire_code AFTER UPDATE ON records
  WHEN OLD.collection='students' AND (NEW.collection<>OLD.collection OR NEW.id<>OLD.id
    OR json_extract(NEW.value,'$.code') IS NOT json_extract(OLD.value,'$.code'))
  BEGIN
    DELETE FROM guardian_invites WHERE student_id=OLD.id OR anchor_id=OLD.id;
  END;
`

export function guardianStamp(store: Store): number {
  return Number(store.db.prepare('SELECT COALESCE(MAX(seq),0) AS stamp FROM guardian_versions').get()!.stamp)
}

export function guardianUnchanged(store: Store, account: string, stamp: number): boolean {
  return !store.db.prepare('SELECT 1 FROM guardian_versions WHERE account_id=? AND seq>?').get(account, stamp)
}
