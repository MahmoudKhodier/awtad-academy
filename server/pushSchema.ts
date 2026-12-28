// Never expose these tables in Academy snapshots. Revoking a session deletes
// its subscription, queued jobs and pending provider receipts in the same write.
export const pushSchema = `
  CREATE TABLE IF NOT EXISTS push_devices (
    id TEXT PRIMARY KEY,
    session TEXT NOT NULL UNIQUE REFERENCES sessions(digest) ON DELETE CASCADE,
    endpoint_hash TEXT NOT NULL UNIQUE,
    channel TEXT NOT NULL CHECK(channel IN ('web','expo')),
    destination TEXT NOT NULL CHECK(json_valid(destination)),
    lang TEXT NOT NULL CHECK(lang IN ('ar','en'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS push_reminders (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    address_hash TEXT NOT NULL,
    lang TEXT NOT NULL CHECK(lang IN ('ar','en'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS push_jobs (
    id TEXT PRIMARY KEY,
    device TEXT REFERENCES push_devices(id) ON DELETE CASCADE,
    teacher TEXT REFERENCES push_reminders(account_id) ON DELETE CASCADE,
    event TEXT NOT NULL CHECK(json_valid(event)),
    due INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    receipt TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','done','dropped')),
    CHECK ((teacher IS NULL) <> (device IS NULL) OR (teacher IS NULL AND device IS NULL AND state='done'))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS push_due ON push_jobs(state,due);
  CREATE INDEX IF NOT EXISTS push_for_device ON push_jobs(device);
  CREATE INDEX IF NOT EXISTS push_for_teacher ON push_jobs(teacher);
  CREATE TRIGGER IF NOT EXISTS push_end_consent AFTER UPDATE OF enabled,role ON accounts
    WHEN NEW.enabled=0 OR NEW.role<>OLD.role
  BEGIN
    DELETE FROM push_reminders WHERE account_id=OLD.id;
  END;
`
