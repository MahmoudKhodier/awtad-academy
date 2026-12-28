import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { defaultBook } from '../study';
import { studentKey } from '../storage';
import type { Output, Report } from '../playback';
import type { LearningScreenProps, Notebook } from '../types';

// Exercise the real session, notebook, reader and audio queue. Only the native
// controls, device storage and playback output are replaced with local fixtures.
test('A pupil can finish listening, bookmark by keyboard and keep a game choice across activities', async t => {
  const { createRoot } = require('react-dom/client');
  const native = require('react-native-web');
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } });
  const values = new Map<string, string>();
  const localStorage = {
    getItem(key: string) { return values.get(key) ?? null; },
    setItem(key: string, value: string) { values.set(key, value); },
  };
  const globals = {
    window: { HTMLIFrameElement: class {}, localStorage },
    document: { addEventListener() {}, removeEventListener() {} },
    navigator: {}, IS_REACT_ACT_ENVIRONMENT: true,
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
  type Button = { accessibilityLabel?: string; 'aria-checked'?: boolean; 'aria-pressed'?: boolean; onPress: () => void };
  type TextProps = React.PropsWithChildren<{
    testID?: string; onKeyDown?: (event: { key: string; preventDefault(): void }) => void;
  }>;
  const buttons = new Map<string, Button>();
  const text = new Map<string, TextProps>();
  const group = ({ children }: React.PropsWithChildren) => children;
  mock('react-native', {
    ...native, useWindowDimensions: () => ({ width: 320, height: 568, fontScale: 1 }),
    AppState: { addEventListener: () => ({ remove() {} }) },
    ScrollView: group, View: group, Modal: group, KeyboardAvoidingView: group, ActivityIndicator: () => null,
    Text: function Text(props: TextProps) {
      if (props.testID) text.set(props.testID, props);
      return React.Children.toArray(props.children).filter(child => React.isValidElement(child) && child.type === Text);
    },
    Pressable(props: Button) {
      if (props.accessibilityLabel) buttons.set(props.accessibilityLabel, props);
      return null;
    },
  });
  mock('@react-native-async-storage/async-storage', localStorage);
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  mock('../Ornaments', { PageCorner: () => null, MarginStar: () => null });
  mock('../GameArt', { GameArt: () => null });
  mock('../Whiteboard', {});
  mock('../LinkPractice', {});
  mock('react-native-svg', {});
  const clips: { url: string; report: Report }[] = [];
  mock('../output', { createOutput: (): Output => ({
    open(url, report) { clips.push({ url, report }); report('playing'); },
    pause() {}, resume() {}, dispose() {},
  }) });
  const { LearningScreen } = require('../LearningScreen') as typeof import('../LearningScreen');
  try {
    for (const lang of ['en', 'ar'] as const) {
      const ar = lang === 'ar';
      const assignment = { surah: 67, from: 3, to: 5 };
      const initial = defaultBook(assignment);
      initial.audio = { mode: 'single', repeat: 3, reciterId: 'husary' };
      const key = studentKey(lang) + 'notebook';
      values.set(key, JSON.stringify(initial));
      const read = (): Notebook => JSON.parse(values.get(key)!);
      let visits = 0;
      const props: LearningScreenProps = {
        lang, studentId: lang, assignment, openListening: true, openAssignment: true,
        onBack() {}, onProgress() { assert.fail('Listening must not mark reading, review or quiz progress'); },
        planTask: { kind: 'listen', open: () => visits++ },
      };
      async function render() {
        buttons.clear();
        text.clear();
        await React.act(async () => root.render(React.createElement(LearningScreen, props)));
      }
      async function press(label: string) {
        const button = buttons.get(label);
        assert.ok(button, label);
        await React.act(async () => button.onPress());
        await render();
      }
      const listen = ar ? 'استمع للورد كاملًا' : 'Listen to full passage';
      const plan = ar ? 'تسجيل الإنجاز في الخطة' : 'Go to plan to mark done';
      const close = ar ? 'إغلاق' : 'Close';
      clips.length = 0;
      await render();
      await press([...buttons.keys()].find(k => k.startsWith(ar ? 'القارئ والتكرار' : 'Reciter & repeats'))!);
      assert.ok(!buttons.has(ar ? 'الآية المحددة فقط' : 'Only the selected ayah'));
      await press(ar ? 'العودة للاستماع' : 'Back to listening');
      assert.equal(clips.length, 0);
      await press(listen);
      for (let i = 0; i < 9; i++) {
        assert.equal(clips.length, i + 1);
        assert.ok(clips[i].url.endsWith('06700' + (Math.floor(i / 3) + 3) + '.mp3'));
        assert.ok(!buttons.has(plan));
        await React.act(async () => clips[i].report('ended'));
        await render();
      }
      assert.ok(text.has('assigned-listened'));
      assert.deepEqual(read().audio, initial.audio);
      assert.deepEqual(read().read, []);
      assert.equal(visits, 0);
      await press(plan);
      assert.equal(visits, 1);
      await press(close);
      for (const [number, pressed] of [[3, 'Enter'], [4, ' ']] as const) {
        const verse = text.get('learn-ayah-67:' + number)!;
        let prevented = false;
        await React.act(async () => verse.onKeyDown!({ key: pressed, preventDefault() { prevented = true; } }));
        await render();
        assert.ok(prevented);
        assert.equal(read().position.key, '67:' + number);
      }
      await press(ar ? 'ضع علامة' : 'Bookmark');
      assert.deepEqual(read().bookmarks, ['67:4']);
      await press(ar ? 'الألعاب' : 'Games');
      const game = ar ? 'بطاقات الذاكرة' : 'Memory match';
      await press(game);
      await press(ar ? 'اقرأ واستمع' : 'Read and listen');
      await press(close);
      assert.equal(buttons.get(game)?.['aria-checked'], true);
    }
  } finally { await React.act(async () => root.unmount()); }
});
