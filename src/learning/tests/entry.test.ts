import assert from 'node:assert/strict';
import test from 'node:test';
import { getAyah } from '../../../packages/quran';
import { noInk, restoreBoard } from '../ink';
import { collectMarks, markWord, practiceWords, restoreMarks } from '../marks';
import { beginRecall, createQuiz } from '../rounds';
import { createDocumentStore, studentKey } from '../storage';
import {
  assignedRange, atStart, defaultBook, loadPassage, pageSlice, passageHeading, passageName, restoreBook,
} from '../study';

const lesson = { surah: 67, from: 1, to: 5 };
const elsewhere = atStart({ kind: 'page', page: 42 });

test('Read and Practise open the requested range once, while normal entry resumes the saved page', () => {
  const saved = {
    ...defaultBook(lesson), position: elsewhere, bookmarks: ['67:2'], boards: ['67:1'],
    read: ['67:3'], difficult: ['67:4'], mastered: ['67:5'], practice: beginRecall(['1:2']),
  };
  const resumed = restoreBook(saved, lesson);
  assert.deepEqual(resumed.position, elsewhere);
  const opened = restoreBook(saved, lesson, true);
  assert.deepEqual(opened, { ...resumed, position: atStart(assignedRange(lesson)) });
  const keys = ['67:1', '67:2', '67:3', '67:4', '67:5'];
  assert.deepEqual(pageSlice(opened.position).map(a => a.key), keys);
  assert.deepEqual(createQuiz(loadPassage(opened.position.passage), 'missing').keys, keys);
  assert.deepEqual(opened.practice, saved.practice);
  assert.deepEqual(saved.position, elsewhere);

  const moved = { ...opened, position: { ...opened.position, key: '67:4' } };
  assert.equal(restoreBook(moved, lesson).position.key, '67:4');
  assert.equal(restoreBook(moved, lesson, true).position.key, '67:1');
  const review = { surah: 2, from: 254, to: 261 };
  assert.deepEqual(restoreBook(moved, review, true).position, atStart(assignedRange(review)));
});

test('An absent or invalid explicit range cannot replace valid unassigned reading', () => {
  const saved = { ...defaultBook(), position: elsewhere };
  assert.deepEqual(restoreBook(saved, undefined, true).position, elsewhere);
  assert.deepEqual(restoreBook(saved, { ...lesson, to: 999 }, true).position, elsewhere);
});

test('Opening a lesson keeps board notes and local highlights separate from teacher feedback', async () => {
  const verse = getAyah(67, 1)!;
  const book = markWord({ ...defaultBook(lesson), position: elsewhere, boards: [verse.key] }, verse, 2, 'mastered');
  const board = { version: 1, note: 'repeat', art: { ...noInk(), highlight: [2], covered: [3] } };
  const prefix = studentKey('family/one');
  const data = new Map([
    [prefix + 'notebook', JSON.stringify(book)],
    [prefix + 'board/' + verse.key, JSON.stringify(board)],
  ]);
  const store = createDocumentStore({
    getItem: async key => data.get(key) ?? null,
    setItem: async () => assert.fail('Opening a document must not save it'),
  });
  const opened = restoreBook(JSON.parse((await store.get(prefix + 'notebook')).value!), lesson, true);
  const teacher = restoreMarks([
    { surah: 67, ayah: 1, word: 2, status: 'mastered' },
    { surah: 67, ayah: 1, word: 2, status: 'practice' },
    { surah: 67, ayah: 1, word: 999, status: 'practice' },
  ]);
  assert.deepEqual(practiceWords(collectMarks(opened, teacher)), { '67:1': [2] });
  assert.deepEqual(opened.words, book.words);
  assert.equal(collectMarks(opened).get(verse.key)?.words.get(2), 'mastered');
  assert.deepEqual(opened.boards, [verse.key]);
  const savedBoard = await store.get(prefix + 'board/' + opened.position.key);
  assert.deepEqual(restoreBoard(JSON.parse(savedBoard.value!), verse), board);
});

test('Switching siblings while loading ignores the disposed session, even on a late read failure', async () => {
  const first = studentKey('family/one') + 'notebook';
  const second = studentKey('family/two') + 'notebook';
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const store = createDocumentStore({
    getItem: async key => {
      if (key === first) await delayed;
      if (key === 'failed') { await delayed; throw new Error('offline'); }
      return JSON.stringify({ ...defaultBook(lesson), position: elsewhere,
        bookmarks: key === first ? ['1:2'] : ['1:3'] });
    },
    setItem: async () => assert.fail('No write on load'),
  });
  let current = first;
  const events: string[] = [];
  const load = (key: string) => store.loadJson(key, {
    active: () => current === key,
    ready: raw => {
      const book = restoreBook(raw, lesson, true);
      events.push(book.position.key, ...book.bookmarks);
    },
    error: status => events.push(status),
  });
  const old = load(first);
  current = 'failed';
  const failed = load(current);
  current = second;
  await load(second);
  release();
  await Promise.all([old, failed]);
  assert.deepEqual(events, ['67:1', '1:3']);
});

test('A late failure of a pending save does not change the status of a newer entry', async () => {
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const store = createDocumentStore({
    getItem: async () => null,
    setItem: async () => { await delayed; throw new Error('full'); },
  });
  const key = studentKey('family/one') + 'notebook';
  const writing = store.put(key, JSON.stringify({ ...defaultBook(lesson), bookmarks: ['1:2'], position: elsewhere }));
  let active = true;
  const events: string[] = [];
  await store.loadJson(key, {
    active: () => active,
    ready: raw => {
      const book = restoreBook(raw, lesson, true);
      events.push(book.position.key, ...book.bookmarks);
      active = false;
      release();
    },
    error: status => events.push(status),
  });
  assert.equal(await writing, false);
  assert.deepEqual(events, ['67:1', '1:2']);
  assert.equal((await store.get(key)).unsaved, true);
});

test('Active sessions still report unreadable notebooks and recover unsaved highlights', async () => {
  const store = createDocumentStore({
    getItem: async () => '{',
    setItem: async () => { throw new Error('full'); },
  });
  const key = studentKey('family/one') + 'notebook';
  const events: string[] = [];
  const load = () => store.loadJson(key, {
    active: () => true,
    ready: (raw, unsaved) => {
      const book = restoreBook(raw, lesson, true);
      events.push(unsaved ? 'unsaved' : 'ready', ...book.difficult);
    },
    error: status => events.push(status),
  });
  await load();
  assert.deepEqual(events, ['read-error']);
  await store.put(key, JSON.stringify({ ...defaultBook(lesson), difficult: ['67:1'] }));
  await load();
  assert.deepEqual(events, ['read-error', 'unsaved', '67:1']);
});

test('The narrow Arabic heading keeps both numbers with their labels and leaves progress labels unchanged', () => {
  const range = assignedRange(lesson);
  assert.equal(passageHeading(range, 'ar', 296), 'سورة الملك\nمن\u00a0١ إلى\u00a0٥');
  assert.equal(passageHeading(assignedRange({ surah: 2, from: 255, to: 255 }), 'ar', 296), 'البقرة\nالآية\u00a0٢٥٥');
  assert.equal(passageHeading(range, 'ar', 296, false), 'سورة الملك · من ١ إلى ٥');
  assert.match(passageHeading(range, 'ar', 246, false), /\n/);
  assert.equal(passageHeading(range, 'ar', 500), 'سورة الملك · من ١ إلى ٥');
  assert.equal(passageHeading(elsewhere.passage, 'ar', 296), passageName(elsewhere.passage, 'ar'));
  assert.equal(passageHeading(range, 'en', 296), passageName(range, 'en'));
  assert.equal(passageName(range, 'ar'), 'سورة الملك · من ١ إلى ٥');
});
