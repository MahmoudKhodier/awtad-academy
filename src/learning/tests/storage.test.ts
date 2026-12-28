import assert from 'node:assert/strict';
import test from 'node:test';
import { type Baseline, createDocumentStore, studentKey } from '../storage';

const book = studentKey('one') + 'notebook';
const board = studentKey('one') + 'board/67:1';

test('Native reads release the original ink JSON and saves need no extra read', async () => {
  let reads = 0;
  let value = '"ink"';
  const store = createDocumentStore({
    getItem: async () => { reads++; return value; },
    setItem: async (_, next) => { value = next; },
  });
  const entry = await store.get(board);
  assert.equal(entry.value, '"ink"');
  assert.equal(entry.base.raw, null);
  assert.equal(await store.put(board, '"new"', entry.base), true);
  assert.equal(entry.base.raw, null);
  assert.equal(value, '"new"');
  assert.equal(reads, 1);
});

function shared() {
  const data = new Map<string, string>();
  const checks: (string | null)[] = [];
  const control = { fail: false, wait: Promise.resolve() };
  const tab = () => createDocumentStore({
    getItem: async key => data.get(key) ?? null,
    setItem: async () => assert.fail('unguarded write'),
    compareAndSet: async (key, expected, value) => {
      checks.push(expected);
      await control.wait;
      if (control.fail) throw new Error('full');
      if ((data.get(key) ?? null) !== expected) return false;
      data.set(key, value);
      return true;
    },
  });
  return { data, checks, control, tab };
}

test('Two tabs race to create a notebook. Further edits and remounts retain the losing draft until explicit reload', async () => {
  const { data, tab, checks } = shared();
  const a = tab(), b = tab();
  const before = (await a.get(book)).base, stale = (await b.get(book)).base;
  const saved = '{"bookmarks":["67:1"]}';
  assert.deepEqual(await Promise.all([
    a.put(book, saved, before), b.put(book, '{"page":2}', stale),
  ]), [true, false]);
  assert.equal(stale.conflict, true);
  assert.equal(data.get(book), saved);
  assert.equal(await b.put(book, '{"page":3}', stale), false);
  assert.deepEqual(checks, [null, null]);
  const draft = await b.get(book);
  assert.equal(draft.unsaved, true);
  assert.equal(draft.base, stale);
  assert.equal(draft.value, '{"page":3}');
  let fresh!: Baseline;
  await b.loadJson(book, {
    active: () => true, error: reason => assert.fail(reason),
    ready: (value, unsaved, base) => {
      assert.deepEqual(value, { bookmarks: ['67:1'] });
      assert.equal(unsaved, false);
      fresh = base;
    },
  }, stale);
  assert.equal((await b.get(book)).value, saved);
  assert.deepEqual(checks, [null, null]);
  assert.equal(await b.put(book, '{"bookmarks":["67:1"],"page":4}', fresh), true);
  assert.equal(checks.at(-1), saved);
});

test('Rapid edits share the last successful persisted value even across a pending remount and coalesced writes', async () => {
  const { data, tab, checks, control } = shared();
  data.set(board, '{ "note": "existing" }');
  let release!: () => void;
  control.wait = new Promise(resolve => { release = resolve; });
  const docs = tab();
  const initial = (await docs.get(board)).base;
  const registered: string[] = [];
  const first = docs.put(board, '"a"', initial, () => registered.push('a'));
  const reopened = await docs.get(board);
  assert.equal(reopened.value, '"a"');
  assert.deepEqual(checks, ['{ "note": "existing" }']);
  const middle = docs.put(board, '"ab"', reopened.base);
  const last = docs.put(board, '"abc"', reopened.base, () => registered.push('abc'));
  release();
  assert.deepEqual(await Promise.all([first, middle, last]), [true, true, true]);
  assert.deepEqual(checks, ['{ "note": "existing" }', '"a"']);
  assert.deepEqual(registered, ['abc']);
  assert.equal(data.get(board), '"abc"');
});

test('Failed saves retry from the original baseline. A later remote edit blocks both retry and board registration', async () => {
  const { data, tab, control } = shared();
  const docs = tab();
  const base = (await docs.get(board)).base;
  control.fail = true;
  assert.equal(await docs.put(board, '"first"', base), false);
  assert.equal(base.conflict, false);
  control.fail = false;
  assert.equal(await docs.put(board, '"first"', (await docs.get(board)).base), true);
  control.fail = true;
  assert.equal(await docs.put(board, '"next"', base), false);
  control.fail = false;
  data.set(board, '"remote"');
  const retry = docs.put(board, '"next"', (await docs.get(board)).base, () => assert.fail('registered stale board'));
  const events: unknown[] = [];
  await docs.loadJson(board, {
    active: () => true, ready: raw => events.push(raw), error: status => events.push(status),
  });
  assert.equal(await retry, false);
  assert.deepEqual(events, ['next', 'conflict']);
  assert.equal(data.get(board), '"remote"');
});

test('A separate read cannot rebase an open board. Unreadable, superseded or abandoned reloads preserve the draft', async () => {
  const { data, tab } = shared();
  const docs = tab();
  const open = (await docs.get(board)).base;
  data.set(board, '"remote"');
  assert.equal((await docs.get(board)).value, '"remote"');
  assert.equal(await docs.put(board, '"draft"', open), false);
  const events: string[] = [];
  const reload = (active: boolean) => docs.loadJson(board, {
    active: () => active, ready: () => events.push('discarded'), error: reason => events.push(reason),
  }, open);
  data.set(board, '{');
  await reload(true);
  data.set(board, '"newer"');
  await reload(false);
  const delayed = reload(true);
  await docs.put(board, '"edited"', open);
  await delayed;
  assert.deepEqual(events, ['reload-error', 'reload-error']);
  assert.equal((await docs.get(board)).value, '"edited"');
  assert.equal(data.get(board), '"newer"');
});
