export interface Store {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  compareAndSet?(key: string, expected: string | null, value: string): Promise<boolean>;
}

/** AsyncStorage on web uses the same localStorage keys. Keep both operations
 * synchronous even on origins where the Web Locks API is unavailable. */
export async function webCompareAndSet(key: string, expected: string | null, value: string) {
  function commit() {
    const storage = window.localStorage;
    const current = storage.getItem(key);
    if (current === value) return true;
    if (current !== expected) return false;
    storage.setItem(key, value);
    return true;
  }
  return navigator.locks ? navigator.locks.request(key, commit) : commit();
}

export function studentKey(studentId: string) {
  return '@awtad/study/v1/' + encodeURIComponent(studentId) + '/';
}

// A read owns its baseline. Queued edits and remounts of that draft share it,
// but an independent read (e.g. a board preview) must never advance it.
export type Baseline = { raw: string | null; conflict: boolean };
type Write = { value: string; done: Promise<boolean>; failed: boolean; base: Baseline };
type Read = { value: string | null; unsaved: boolean; base: Baseline; done?: Promise<boolean> };

/**
 * Serialize writes per document. A fast switch to another ayah and back must see
 * the latest local ink, even while a native database write is still in progress.
 * An unsaved document stays available for retry during the current app session.
 */
export function createDocumentStore(storage: Store) {
  const pending = new Map<string, Write>();
  const reading = new Map<string, { count: number; newer?: Write }>();

  const local = (job: Write) => ({ value: job.value, unsaved: job.failed, done: job.done, base: job.base });
  // Native board previews only need the restored reference, never the original ink JSON.
  const saved = (value: string | null): Read => ({
    value, unsaved: false, base: { raw: storage.compareAndSet ? value : null, conflict: false },
  });

  async function get(key: string): Promise<Read> {
    const queued = pending.get(key);
    if (queued) return local(queued);
    // A newer save can start and finish before a slow getItem returns. Retain
    // its snapshot just for the lifetime of outstanding reads of this key.
    const read = reading.get(key) ?? { count: 0 };
    reading.set(key, read);
    read.count++;
    try {
      const value = await storage.getItem(key);
      return read.newer ? local(read.newer) : saved(value);
    } catch (error) {
      if (read.newer) return local(read.newer);
      throw error;
    } finally {
      if (--read.count === 0) reading.delete(key);
    }
  }

  /** A new entry, edit or unmount can supersede either the read or its pending save. */
  async function loadJson(key: string, target: {
    active: () => boolean;
    ready: (raw: unknown, unsaved: boolean, base: Baseline) => void;
    error: (status: 'read-error' | 'write-error' | 'conflict' | 'reload-error') => void;
  }, replace?: Baseline) {
    try {
      const draft = pending.get(key);
      const read = replace ? saved(await storage.getItem(key)) : await get(key);
      if (!target.active()) return;
      // Even a cached read yields to the caller. Another edit can replace
      // that queued write before we deliver it to the reopening session.
      const latest = pending.get(key);
      const result = !replace && latest ? local(latest) : read;
      const raw: unknown = result.value === null ? null : JSON.parse(result.value);
      // A failed or abandoned reload must leave the draft recoverable.
      if (replace && (raw === null || draft?.base !== replace || latest !== draft)) return target.error('reload-error');
      if (raw === null && result.value !== null) return target.error('read-error');
      target.ready(raw, result.unsaved, result.base);
      if (replace) pending.delete(key);
      if (!result.unsaved && result.done && !(await result.done) && target.active()) {
        target.error(result.base.conflict ? 'conflict' : 'write-error');
      }
    } catch {
      if (target.active()) target.error(replace ? 'reload-error' : 'read-error');
    }
  }

  function put(key: string, value: string, base: Baseline = { raw: null, conflict: false }, onSaved?: () => void) {
    const previous = pending.get(key);
    const job: Write = { value, done: Promise.resolve(true), failed: false, base };
    pending.set(key, job);
    const read = reading.get(key);
    if (read) read.newer = job;

    job.done = (previous?.done ?? Promise.resolve(true)).then(async () => {
      // A newer snapshot supersedes this one if the previous write was slow.
      if (pending.get(key) !== job) return true;
      try {
        if (storage.compareAndSet) {
          if (base.conflict || !await storage.compareAndSet(key, base.raw, value)) {
            base.conflict = job.failed = true;
            return false;
          }
          // Advance even if a newer snapshot arrived while waiting for the lock.
          base.raw = value;
        } else await storage.setItem(key, value);
      } catch {
        job.failed = true;
        return false;
      }
      if (pending.get(key) === job) {
        pending.delete(key);
        onSaved?.();
      }
      return true;
    });
    return job.done;
  }

  // Reopening from a plan can show a different starting ayah. Retry the
  // failed edit itself, without turning that opening choice into a new edit.
  function retry(key: string, base: Baseline, onSaved?: () => void) {
    const draft = pending.get(key);
    if (draft?.base !== base || !draft.failed || base.conflict) return;
    return put(key, draft.value, base, onSaved);
  }

  return { get, put, retry, loadJson };
}
