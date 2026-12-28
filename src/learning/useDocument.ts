import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { type Baseline, createDocumentStore, webCompareAndSet } from './storage';

const store = createDocumentStore(Platform.OS === 'web' ? {
  getItem: AsyncStorage.getItem, setItem: AsyncStorage.setItem, compareAndSet: webCompareAndSet,
} : AsyncStorage);
export type DocumentStatus = 'loading' | 'ready' | 'read-error' | 'write-error' | 'temporary' | 'conflict' | 'reload-error';
export type Edit<T> = (change: (current: T) => T) => void;

/** The owning component is keyed by student or by student and ayah. */
export function useDocument<T>(key: string, restore: (raw: unknown, replacing: boolean) => T, onSaved?: (value: T) => void) {
  const initial = useRef(restore);
  const [value, setValue] = useState(() => initial.current(null, false));
  const current = useRef(value);
  // Undefined closes edits during loading and after unmount. Null is the
  // learner's explicit choice to keep working without saving this session.
  const base = useRef<Baseline | null | undefined>(undefined);
  const [status, setStatus] = useState<DocumentStatus>('loading');
  const [reload, setReload] = useState<{ replace?: Baseline }>({});
  const revision = useRef(0);

  useEffect(() => {
    const step = ++revision.current;
    setStatus('loading');
    void store.loadJson(key, {
      active: () => revision.current === step,
      ready: (raw, unsaved, baseline) => {
        const loaded = initial.current(raw, !!reload.replace);
        // Restorers supply defaults for missing data. Never let those defaults
        // overwrite a stored document from an unsupported version of the app.
        if (raw !== null && loaded && typeof loaded === 'object' && 'version' in loaded &&
            (typeof raw !== 'object' || !('version' in raw) || raw.version !== loaded.version)) {
          throw new Error('Unsupported study document');
        }
        base.current = baseline;
        current.current = loaded;
        setValue(loaded);
        setStatus(baseline.conflict ? 'conflict' : unsaved ? 'write-error' : 'ready');
      },
      error: error => {
        if (error === 'reload-error') base.current = reload.replace;
        setStatus(error);
      },
    }, reload.replace);
    return () => { revision.current++; base.current = undefined; };
  }, [key, reload]);

  const save = useCallback((snapshot: T, retry = false) => {
    const baseline = base.current;
    if (!baseline) return;
    const notify = onSaved && (() => onSaved(snapshot));
    const writing = retry ? store.retry(key, baseline, notify)
      : store.put(key, JSON.stringify(snapshot), baseline, notify);
    if (!writing) return;
    const step = ++revision.current;
    void writing.then(saved => {
      if (revision.current === step) setStatus(saved ? 'ready' : baseline.conflict ? 'conflict' : 'write-error');
    });
  }, [key, onSaved]);

  const edit: Edit<T> = useCallback(change => {
    if (base.current === undefined) return;
    const next = change(current.current);
    if (next === current.current) return;
    current.current = next;
    setValue(next);
    if (base.current) save(next);
  }, [save]);

  function retry() {
    if (status === 'write-error') save(current.current, true);
    else if (status === 'read-error' && base.current === undefined) setReload({});
    else if ((status === 'conflict' || status === 'reload-error') && base.current?.conflict) {
      setReload({ replace: base.current });
    }
  }

  return {
    value, edit, status, retry,
    keepTemporary: () => {
      if (status !== 'read-error' || base.current !== undefined) return;
      base.current = null;
      setStatus('temporary');
    },
  };
}
