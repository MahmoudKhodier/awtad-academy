import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { getAyahByKey } from '../../../packages/quran';
import { defaultBook } from '../study';
import { boardHeight, boardWidth, type Board } from '../ink';
import { studentKey } from '../storage';

test('board controls, practice and per-student saved boards distinguish the source from the inserted ayah', async t => {
  const { createRoot } = require('react-dom/client');
  const native = require('react-native-web');
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } });
  for (const [key, value] of Object.entries({ window: { HTMLIFrameElement: class {} }, IS_REACT_ACT_ENVIRONMENT: true })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key); });
  }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    t.after(() => { if (old) require.cache[id] = old; else delete require.cache[id]; });
  }
  let width = 320;
  let height = 844;
  let fontScale = 1;
  let layout: ((event: unknown) => void) | undefined;
  let frame: { alignItems: string; width: number | string };
  type Ink = {
    onLayout: (event: unknown) => void;
    onResponderGrant: (event: unknown) => boolean;
    onResponderRelease: (event: unknown) => void;
    onResponderTerminationRequest: () => boolean;
  };
  let ink: Ink;
  type Button = React.PropsWithChildren<{
    accessibilityLabel: string; 'aria-expanded'?: boolean; 'aria-pressed'?: boolean; disabled?: boolean; onPress: () => void;
    style: (state: { pressed: boolean }) => unknown;
  }>;
  const buttons = new Map<string, Button>();
  const order: string[] = [];
  const text: string[] = [];
  const labels: string[] = [];
  const rows: Button[] = [];
  const Group = ({ children }: React.PropsWithChildren) => children;
  mock('react-native', {
    ...native, useWindowDimensions: () => ({ width, height, fontScale }),
    Modal: Group, KeyboardAvoidingView: Group, TextInput: () => null, ActivityIndicator: () => null,
    View(props: React.PropsWithChildren<Partial<Ink> & { testID?: string; style: unknown }>) {
      layout ??= props.onLayout;
      if (props.testID === 'learn-board-viewport') {
        const child = React.Children.only(props.children) as React.ReactElement<{ style: unknown }>;
        frame = { alignItems: native.StyleSheet.flatten(props.style).alignItems,
          width: native.StyleSheet.flatten(child.props.style).width };
      }
      if (props.testID === 'learn-ink') {
        order.push('paper');
        ink = props as Ink;
        const style = native.StyleSheet.flatten(props.style);
        assert.equal(style.aspectRatio, boardWidth / boardHeight);
        assert.equal(style.touchAction, 'none');
        assert.equal(ink.onResponderTerminationRequest(), false);
      }
      return props.children;
    },
    ScrollView({ children, testID }: React.PropsWithChildren<{ testID?: string }>) {
      if (testID) order.push(testID);
      return children;
    },
    Text({ children, style }: React.PropsWithChildren<{ style: unknown }>) {
      const font = native.StyleSheet.flatten(style);
      if (font.fontFamily === 'AwtadQuran') {
        assert.equal(font.writingDirection, 'rtl');
        if (font.textAlign === 'right') text.push(String(children));
      } else labels.push(String(children));
      return null;
    },
    Pressable(props: Button) {
      if (!props.accessibilityLabel) {
        rows.push(props);
        return props.children;
      }
      order.push(props.accessibilityLabel);
      buttons.set(props.accessibilityLabel, props);
      return null;
    },
  });
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  mock('../useRecital', { useRecital: () => ({ stop() {} }) });
  mock('../Recite', { ReciteButton: () => null });
  mock('../BoardSave', {});
  mock('react-native-svg', { __esModule: true, default: ({ viewBox }: { viewBox: string }) => {
    assert.equal(viewBox, '0 0 1000 620');
    return null;
  } });
  const saved = new Map<string, Board>();
  const localStorage = {
    getItem(key: string) { return saved.has(key) ? JSON.stringify(saved.get(key)) : null; },
    setItem(key: string, value: string) { saved.set(key, JSON.parse(value)); },
  };
  Object.defineProperty(window, 'localStorage', { value: localStorage });
  mock('@react-native-async-storage/async-storage', {
    async getItem(key: string) { return localStorage.getItem(key); },
    async setItem(key: string, value: string) { localStorage.setItem(key, value); },
  });
  const { LanguageContext } = require('../ui') as typeof import('../ui');
  const { Whiteboard } = require('../Whiteboard') as typeof import('../Whiteboard');
  const { PassagePicker } = require('../PassagePicker') as typeof import('../PassagePicker');
  try {
    for (const lang of ['ar', 'en'] as const) {
      const ar = lang === 'ar';
      const initialSavedCount = saved.size;
      let book = defaultBook({ surah: 67, from: 1, to: 5 });
      async function render() {
        layout = undefined;
        buttons.clear();
        order.length = text.length = labels.length = 0;
        await React.act(async () => root.render(React.createElement(LanguageContext.Provider, { value: lang },
          React.createElement(Whiteboard, { book, wide: width >= 750, studentId: lang, onSaved() {}, pickerOpen: false,
            edit: change => { book = change(book); } }))));
      }
      async function press(label: string) {
        const button = buttons.get(label);
        assert.ok(button && !button.disabled, label);
        await React.act(async () => button.onPress());
        await render();
      }
      const clear = ar ? 'امسح الرسم' : 'Clear drawing';
      const toolbar = ar ? ['إدراج آية', 'تراجع', 'إعادة', 'تكبير', clear] : ['Insert ayah', 'Undo', 'Redo', 'Enlarge', clear];
      const savedLabel = ar ? 'سبوراتي · ٠' : 'Saved boards · 0';
      const hide = ar ? 'إخفاء النص المرجعي' : 'Hide reference text';
      const show = ar ? 'إظهار النص المرجعي' : 'Show reference text';
      const hideWords = ar ? 'إخفاء كلمات التدريب' : 'Hide practice words';
      const showWords = ar ? 'إظهار كلمات التدريب' : 'Show practice words';
      const left = ar ? 'تكبير اليسار' : 'Zoom left';
      const right = ar ? 'تكبير اليمين' : 'Zoom right';
      const whole = ar ? 'الورقة كاملة' : 'Full page';
      const art = () => saved.get(studentKey(lang) + 'board/' + book.position.key)!.art;
      const source = () => getAyahByKey(book.position.key)!.text;
      for ([width, fontScale] of [[320, 1], [430, 1], [320, 1.5], [390, 1.5], [1366, 1], [390, 1]]) {
        await render();
        await React.act(async () => layout!({ nativeEvent: { layout: { width: width === 1366 ? 587 : width - 50 } } }));
        await render();
        assert.deepEqual(order.filter(label => toolbar.includes(label)), toolbar);
        assert.ok(order.indexOf(clear) < order.indexOf(ar ? 'قلم' : 'Pen'));
        assert.ok(buttons.get(clear)!.disabled);
        const views = width === 1366 ? [] : [left, whole, right];
        assert.deepEqual(order.filter(label => [left, whole, right].includes(label)), views);
        if (views.length) {
          const h = Number(frame!.width) * boardHeight / boardWidth;
          assert.ok(h >= 318 && h <= 361, 'enlarged paper height ' + h);
          assert.ok(Number(frame!.width) < 2 * (width - 50), 'both views include the middle');
          assert.equal(frame!.alignItems, ar ? 'flex-end' : 'flex-start');
          assert.equal(buttons.get(ar ? right : left)!['aria-pressed'], true);
        } else {
          assert.equal(frame!.width, '100%');
          assert.ok(buttons.has(hideWords));
        }
        for (const label of [...toolbar, ...views, ar ? 'إخفاء كلمة' : 'Hide a word', hide, hideWords]) {
          const style = native.StyleSheet.flatten(buttons.get(label)!.style({ pressed: false }));
          assert.ok(style.minWidth >= 44 && style.minHeight >= 44, label);
        }
        for (const label of [savedLabel, hide, hideWords]) {
          const displayed = React.Children.toArray(buttons.get(label)!.children);
          assert.ok(displayed.some(child => React.isValidElement<React.PropsWithChildren>(child) &&
            child.props.children === label), 'visible and accessible labels agree for ' + label);
        }
        assert.equal(order[order.indexOf('paper') - 1 - views.length], 'learn-board-source');
        assert.equal(text[0], source());
        assert.equal(buttons.get(hide)!['aria-expanded'], true);
      }
      await press(whole);
      assert.equal(frame!.width, '100%');
      await press(right);
      assert.equal(frame!.alignItems, 'flex-end');
      await press(hide);
      assert.equal(buttons.get(show)!['aria-expanded'], false);
      assert.ok(!order.includes('learn-board-source'));
      await press(toolbar[3]);
      assert.ok(!order.includes('learn-board-source'));
      assert.equal(buttons.get(right)!['aria-pressed'], true);
      await press(left);
      await press(show);
      assert.deepEqual(text.filter(line => line === source()), [source(), source()]);
      await press(ar ? 'إغلاق' : 'Close');
      assert.equal(frame!.alignItems, 'flex-start');
      assert.equal(saved.size, initialSavedCount, 'viewing or collapsing the source never writes a drawing');
      const w = Number(frame!.width), h = w * boardHeight / boardWidth;
      const touch = (x: number, y: number) => ({ nativeEvent: { locationX: w * x, locationY: h * y, touches: [{}] } });
      await React.act(async () => {
        ink.onLayout({ nativeEvent: { layout: { width: w, height: h } } });
        assert.equal(ink.onResponderGrant(touch(0.05, 0.1)), true);
        ink.onResponderRelease(touch(0.5, 0.9));
      });
      await render();
      assert.deepEqual(art().strokes[0].points, [50, 62, 500, 558]);
      assert.equal(frame!.width, w);
      await press(right);
      assert.equal(frame!.width, w);
      await React.act(async () => {
        ink.onResponderGrant(touch(0.5, 0.9));
        ink.onResponderRelease(touch(0.95, 0.1));
      });
      await press(whole);
      assert.deepEqual(art().strokes[1].points, [500, 558, 950, 62]);
      await press(toolbar[1]);
      await press(clear);
      assert.equal(art().strokes.length, 1, 'opening the confirmation preserves strokes');
      await press(ar ? 'احتفظ بالرسم' : 'Keep drawing');
      assert.equal(art().strokes.length, 1);
      await press(clear);
      await press(clear);
      assert.equal(art().strokes.length, 0);
      await press(toolbar[1]);
      assert.equal(art().strokes.length, 1);
      await press(hideWords);
      assert.ok(buttons.has(showWords));
      assert.ok(!order.includes('learn-board-source'));
      await press(toolbar[1]);
      assert.equal(text[0], source());
      await press(toolbar[2]);
      assert.ok(!order.includes('learn-board-source'));
      await press(ar ? 'الآية التالية' : 'Next ayah');
      assert.equal(book.position.key, '67:2');
      assert.equal(text[0], source());
      await React.act(async () => layout!({ nativeEvent: { layout: { width: 340 } } }));
      await render();
      await React.act(async () => {
        ink.onLayout({ nativeEvent: { layout: { width: w, height: h } } });
        ink.onResponderGrant(touch(0.5, 0.5));
        ink.onResponderRelease(touch(0.5, 0.5));
      });
      await render();
      assert.equal(frame!.width, w, 'lifting the pen on a new board keeps its zoom');
      [width, height] = [844, 390];
      await render();
      assert.equal(frame!.width, '100%');
      assert.ok(!buttons.has(whole));
      [width, height] = [390, 844];
      await render();
      assert.equal(frame!.width, w);
      assert.deepEqual(art().strokes[0].points, [500, 310]);
      await press(ar ? 'الآية السابقة' : 'Previous ayah');
      assert.ok(!order.includes('learn-board-source'));
      assert.equal(frame!.width, '100%', 'saved boards reopen with all strokes visible');
      assert.deepEqual(art().strokes[0].points, [50, 62, 500, 558]);
      await press(left);
      await press(toolbar[0]);
      const home = ar ? 'سبورة الملك · الآية ١' : 'Board for Al-Mulk · Ayah 1';
      const paper = ar ? 'على الورقة · الملك · الآية ٢' : 'On paper · Al-Mulk · Ayah 2';
      const practice = ar ? 'كلمات التدريب · الملك · الآية ١' : 'Practice words · Al-Mulk · Ayah 1';
      const both = home + ' — ' + paper;
      assert.ok(labels.some(s => s.includes(home) && s.includes(ar ? 'سبوراتي' : 'Saved boards')));
      await press([...buttons.keys()].find(label => label.startsWith(ar ? 'أدرج ' : 'Insert Al-Mulk'))!);
      assert.equal(frame!.width, '100%', 'inserted ayahs fit the page');
      assert.equal(art().ayah, '67:1');
      assert.ok(!labels.includes(both));
      const changeAyah = ar ? 'تغيير الآية' : 'Change ayah';
      await press(changeAyah);
      await press(ar ? 'استبدل الملك · الآية ٢' : 'Replace Al-Mulk · Ayah 2');
      assert.equal(book.position.key, '67:1');
      assert.equal(art().ayah, '67:2');
      assert.ok(labels.includes(both) && labels.includes(practice));
      await press(showWords);
      assert.equal(text[0], source());
      await press(hide);
      assert.ok(labels.includes(both) && buttons.has(hideWords));
      await press(toolbar[3]);
      assert.equal(labels.filter(s => s === both).length, 2, 'also visible in the enlarged board');
      await press(ar ? 'إغلاق' : 'Close');
      await press(toolbar[1]); // Undo showing practice words.
      await press(toolbar[1]); // Undo replacing the ayah.
      assert.equal(art().ayah, '67:1');
      assert.ok(!labels.includes(both) && !order.includes('learn-board-source'));
      await press(toolbar[2]);
      assert.ok(labels.includes(both) && !order.includes('learn-board-source'));
      await press(changeAyah);
      assert.ok(labels.includes(paper));
      await press(ar ? 'أزل الآية من السبورة' : 'Remove ayah from board');
      assert.ok(!labels.includes(both));
      await press(toolbar[1]);
      assert.equal(art().ayah, '67:2');
      await press(ar ? 'الآية التالية' : 'Next ayah');

      // The same board key belongs to two students. Reuse the picker to catch stale row state.
      const other = lang + '/other';
      const stored = saved.get(studentKey(lang) + 'board/67:1')!;
      saved.set(studentKey(other) + 'board/67:1', { ...stored, art: { ...stored.art, ayah: '67:3' } });
      async function list(studentId: string) {
        rows.length = labels.length = text.length = 0;
        await React.act(async () => root.render(React.createElement(LanguageContext.Provider, { value: lang },
          React.createElement(PassagePicker, { studentId, book: { ...book, boards: ['67:1'] }, showSaved: 'boards',
            onClose() {}, onChoose(position, board) {
              assert.equal(board, true);
              book = { ...book, position };
            } }))));
      }
      await list(lang);
      assert.ok(labels.includes(home) && labels.includes(paper));
      assert.ok(text.includes(getAyahByKey('67:2')!.text));
      await list(other);
      assert.ok(!labels.includes(paper) && !text.includes(getAyahByKey('67:2')!.text));
      assert.ok(labels.includes(ar ? 'على الورقة · الملك · الآية ٣' : 'On paper · Al-Mulk · Ayah 3'));
      await list(lang);
      assert.ok(labels.includes(paper));
      rows[0].onPress();
      await render();
      assert.equal(book.position.key, '67:1', 'opens the board, not the inserted ayah');
      assert.ok(labels.includes(both) && labels.includes(practice));
      assert.deepEqual(art().strokes[0].points, [50, 62, 500, 558]);
      book = defaultBook({ surah: 2, from: 282, to: 283 });
      await render();
      assert.equal(text[0], source(), 'the long verse keeps every original character');
    }
  } finally {
    await React.act(async () => root.unmount());
  }
});
