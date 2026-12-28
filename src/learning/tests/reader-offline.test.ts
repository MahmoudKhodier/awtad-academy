import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { getAyah, getTafsir } from '../../../packages/quran';
import { defaultBook } from '../study';
import { studentKey } from '../storage';
import type { Output, Report } from '../playback';
import type { LearningScreenProps, Notebook } from '../types';

const lesson = { surah: 67, from: 1, to: 5 };
const notebook = (id: string) => studentKey(id) + 'notebook';

// Exercise the keyed Session and real reader with synthetic local storage, app
// lifecycle and audio events. No browser, live account or audio request.
test('Offline reader sessions', async t => {
  const { createRoot } = require('react-dom/client');
  const native = require('react-native-web');
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } });
  const data = new Map<string, string>();
  const full = new Set<string>();
  const locks = new Map<string, Promise<void>>();
  const localStorage = {
    getItem(key: string) { return data.get(key) ?? null; },
    setItem(key: string, value: string) {
      if (full.has(key)) throw new Error('Device full');
      data.set(key, value);
    },
  };
  const read = (id: string): Notebook => JSON.parse(data.get(notebook(id))!);
  let requests = 0;
  const globals = {
    window: { HTMLIFrameElement: class {}, localStorage },
    document: { addEventListener() {}, removeEventListener() {} },
    navigator: { locks: { async request(key: string, commit: () => boolean) { await locks.get(key); return commit(); } } },
    fetch() { requests++; throw new Error('Offline'); },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key); });
  }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), previous = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    t.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id]; });
  }
  const listeners = new Set<(state: string) => void>();
  type TextProps = React.PropsWithChildren<{
    testID?: string; 'aria-pressed'?: boolean; onPress?: () => void; href?: string; lang?: string;
    accessibilityLanguage?: string;
  }>;
  const buttons = new Map<string, () => void>();
  const text = new Map<string, TextProps>();
  const platform = { ...native.Platform };
  const opened: string[] = [];
  const group = ({ children }: React.PropsWithChildren) => children;
  mock('react-native', {
    ...native, Platform: platform, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    Linking: { async openURL(url: string) { opened.push(url); throw new Error('Offline'); } },
    AppState: { addEventListener(_event: string, fn: (state: string) => void) {
      listeners.add(fn);
      return { remove() { listeners.delete(fn); } };
    } },
    ScrollView: group, View: group, Modal: group, KeyboardAvoidingView: group, ActivityIndicator: () => null,
    Text: function Text(props: TextProps) {
      if (props.testID) text.set(props.testID, props);
      if (typeof props.children === 'string') {
        if (props.children.includes('QuranEnc.com')) text.set('source', props);
        if (props.children.includes('https://quranenc.com/')) text.set('source-error', props);
      }
      return React.Children.toArray(props.children).filter(child => React.isValidElement(child) && child.type === Text);
    },
    Pressable({ accessibilityLabel, onPress, disabled }: { accessibilityLabel: string; onPress(): void; disabled?: boolean }) {
      if (accessibilityLabel && !disabled) buttons.set(accessibilityLabel, onPress);
      return null;
    },
  });
  mock('@react-native-async-storage/async-storage', localStorage);
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  mock('../Ornaments', { PageCorner: () => null, MarginStar: () => null });
  mock('../GameArt', {});
  mock('../Whiteboard', {});
  mock('../LinkPractice', {});
  mock('react-native-svg', {});
  const clips: Report[] = [];
  let resumes = 0;
  mock('../output', { createOutput: (): Output => ({
    open(_url, report) { clips.push(report); },
    pause() {}, resume() { resumes++; }, dispose() {},
  }) });
  const { LearningScreen } = require('../LearningScreen') as typeof import('../LearningScreen');
  const progress: string[] = [];
  let props: LearningScreenProps;
  async function render(changes?: Partial<LearningScreenProps>) {
    props = { ...props, ...changes };
    buttons.clear();
    text.clear();
    await React.act(async () => root.render(React.createElement(LearningScreen, props)));
  }
  function open(studentId: string, options: Partial<LearningScreenProps> = {}) {
    return render({ studentId, lang: 'en', assignment: lesson, openAssignment: false, onBack() {},
      onProgress() { progress.push(studentId); }, ...options });
  }
  async function act(fn: () => void) {
    await React.act(async () => fn());
    await render();
  }
  function press(label: string) {
    const action = buttons.get(label);
    assert.ok(action, label);
    return act(action);
  }
  const selected = (key: string) => assert.equal(text.get('learn-ayah-' + key)?.['aria-pressed'], true, key);
  const signal = (state: string) => act(() => listeners.forEach(fn => fn(state)));

  try {
    await t.test('a failed save survives switching siblings and retrying from an explicit lesson', async () => {
      const a = 'parent/first', b = 'parent/second';
      full.add(notebook(a));
      await open(a);
      await act(text.get('learn-ayah-67:4')!.onPress!);
      await press('Bookmark');
      assert.ok(buttons.has('Retry'));
      await open(b);
      selected('67:1');
      assert.ok(!buttons.has('Retry'));
      await press('Bookmark');
      await open(a, { openAssignment: true });
      selected('67:1');
      full.delete(notebook(a));
      await press('Retry');
      selected('67:1');
      assert.deepEqual(read(a).bookmarks, ['67:4']);
      assert.deepEqual(read(b).bookmarks, ['67:1']);
      await open(a);
      selected('67:4');
    });

    await t.test('a late failed save retains the latest draft without changing another child', async () => {
      const a = 'slow', b = 'other';
      let release!: () => void;
      locks.set(notebook(a), new Promise<void>(resolve => { release = resolve; }));
      await open(a);
      await act(text.get('learn-ayah-67:2')!.onPress!);
      await press('Bookmark');
      await open(b);
      await act(text.get('learn-ayah-67:3')!.onPress!);
      full.add(notebook(a));
      await act(release);
      selected('67:3');
      assert.ok(!buttons.has('Retry'));
      await open(a);
      selected('67:2');
      full.delete(notebook(a));
      await press('Retry');
      assert.deepEqual(read(a).bookmarks, ['67:2']);
      assert.equal(read(b).position.key, '67:3');
      assert.deepEqual(read(b).bookmarks, []);
    });

    await t.test('conflict recovery only discards a draft once a readable saved notebook is available', async () => {
      const key = notebook('conflict');
      const remote = defaultBook(lesson);
      remote.position.key = '67:3';
      await open('conflict');
      data.set(key, JSON.stringify(remote));
      await act(text.get('learn-ayah-67:4')!.onPress!);
      await press('Bookmark');
      for (const invalid of [undefined, 'null', '{', '{"version":2}']) {
        if (invalid === undefined) data.delete(key);
        else data.set(key, invalid);
        await press('Open saved notebook');
        selected('67:4');
        assert.ok(buttons.has('Unmark'));
        assert.equal(data.get(key), invalid);
      }
      data.set(key, JSON.stringify(remote));
      const reload = buttons.get('Open saved notebook')!;
      await press('Open saved notebook');
      await act(reload);
      assert.ok(!buttons.has('Open saved notebook'));
      selected('67:3');
      await press('Bookmark');
      assert.deepEqual(read('conflict').bookmarks, ['67:3']);
    });

    await t.test('a repeated completion or a callback from a previous child cannot log extra progress', async () => {
      progress.length = 0;
      await open('read');
      const finish = buttons.get('Mark passage read')!;
      // Changing the selected ayah within this page does not change which
      // page the button marks. Only the first tap should be credited.
      const select = text.get('learn-ayah-67:2')!.onPress!;
      await act(() => { select(); finish(); finish(); });
      await open('sibling');
      await act(finish);
      assert.deepEqual(progress, ['read']);
      assert.equal(read('read').read.length, 5);
      assert.equal(read('read').position.key, '67:2');
      assert.equal(data.has(notebook('sibling')), false);
    });

    await t.test('a late temporary-mode tap cannot disable saving after a successful retry', async () => {
      const key = notebook('recovered');
      data.set(key, '{"version":2}');
      await open('recovered');
      const temporary = buttons.get('Continue without saving')!;
      data.set(key, JSON.stringify(defaultBook(lesson)));
      await press('Retry');
      await act(temporary);
      await press('Bookmark');
      assert.deepEqual(read('recovered').bookmarks, ['67:1']);
    });

    await t.test('temporary reading keeps corrupt storage untouched and expires when switching children', async () => {
      const key = notebook('temporary');
      data.set(key, '{');
      await open('temporary', { lang: 'ar' });
      await press('متابعة من دون حفظ');
      await press('التفسير');
      await press('الآية التالية');
      assert.equal(text.get('learn-tafsir')?.children, getTafsir(67, 2)!.text);
      await press('إغلاق');
      selected('67:2');
      const stale = buttons.get('أتممت قراءة الورد')!;
      await open('other');
      const before = progress.length;
      await act(stale);
      assert.equal(progress.length, before);
      assert.equal(data.get(key), '{');
      assert.equal(requests, 0);
      assert.equal(clips.length, 0);
    });

    await t.test('a failed stream keeps the last audible ayah and leaves bilingual tafsir usable offline', async () => {
      const before = clips.length;
      await open('listener');
      await act(text.get('learn-ayah-67:2')!.onPress!);
      await press('Play from here');
      await act(() => clips.at(-1)!('playing'));
      await act(() => clips.at(-1)!('ended'));
      await act(() => clips.at(-1)!('error'));
      assert.ok(buttons.has('Retry'));
      assert.equal(read('listener').position.key, '67:2');
      await press('Tafsir');
      for (const lang of ['en', 'ar'] as const) {
        await render({ lang });
        const entry = getTafsir(67, 2, lang)!;
        assert.equal(text.get('learn-tafsir')?.children, entry.text);
        assert.equal(text.get('learn-tafsir')?.lang, 'ar');
        assert.equal(text.get('source')?.href, entry.url);
      }
      await press('الآية التالية');
      assert.equal(text.get('learn-tafsir')?.children, getTafsir(67, 3)!.text);
      assert.equal(read('listener').position.key, '67:3');
      assert.equal(clips.length - before, 2);
      assert.equal(requests, 0);
    });

    await t.test('finishing a clip between renders preserves its ayah when the next request fails', async () => {
      await open('batched');
      await press('Play passage');
      await act(() => clips.at(-1)!('ended'));
      await act(() => {
        const second = clips.at(-1)!;
        second('playing');
        second('ended');
        clips.at(-1)!('error');
      });
      selected('67:2');
      assert.equal(read('batched').position.key, '67:2');
      assert.deepEqual(read('batched').read, []);
    });

    await t.test('a failed native source link leaves commentary available and only flags the requested URL', async () => {
      platform.OS = 'android';
      try {
        await open('source');
        await press('Tafsir');
        const entry = getTafsir(67, 1, 'en')!;
        assert.deepEqual(opened, []);
        await act(text.get('source')!.onPress!);
        assert.deepEqual(opened, [entry.url]);
        assert.ok(text.has('source-error'));
        assert.equal(text.get('learn-tafsir')?.children, entry.text);
        assert.equal(text.get('learn-tafsir')?.accessibilityLanguage, 'ar');
        await render({ lang: 'ar' });
        assert.ok(!text.has('source-error'));
        assert.equal(text.get('learn-tafsir')?.children, entry.text);
        assert.equal(requests, 0);
      } finally { platform.OS = 'web'; }
    });

    await t.test('My lesson stops an overlapping page queue and opens the first assigned ayah', async () => {
      const saved = defaultBook(lesson);
      saved.position = { passage: { kind: 'page', page: getAyah(67, 2)!.page }, key: '67:2' };
      data.set(notebook('page'), JSON.stringify(saved));
      await open('page');
      await press('Play from here');
      const report = clips.at(-1)!;
      await act(() => report('playing'));
      const count = clips.length;
      await press('My lesson');
      await act(() => report('ended'));
      assert.equal(clips.length, count);
      selected('67:1');
      assert.equal(read('page').position.key, '67:1');
    });

    await t.test('an interruption requires an explicit foreground resume and switching children retires the old player', async () => {
      await open('interrupted');
      const play = buttons.get('Play passage')!;
      await act(play);
      const report = clips.at(-1)!;
      await act(() => report('playing'));
      await signal('background');
      const resume = buttons.get('Resume')!;
      await act(resume);
      await act(() => report('ended'));
      assert.equal(resumes, 0);
      await signal('active');
      assert.equal(resumes, 0);
      await press('Resume');
      assert.equal(resumes, 1);
      await open('replacement');
      const count = clips.length;
      await act(() => { resume(); play(); report('ended'); });
      assert.equal(clips.length, count);
      assert.equal(resumes, 1);
      selected('67:1');
      assert.equal(data.has(notebook('replacement')), false);
    });
  } finally { await React.act(async () => root.unmount()); }
});
