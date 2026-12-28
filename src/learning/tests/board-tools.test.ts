import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import type { Brushes } from '../BoardTools';
import type { ViewStyle } from 'react-native';

// Drive the actual control props in memory so resizing and keyboard input can
// be tested without a browser, native device or student notebook.
test('whiteboard controls wrap, preserve both brushes and follow Arabic and English arrow keys', async t => {
  const { createRoot } = require('react-dom/client');
  const native = require('react-native-web');
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {},
    ownerDocument: { nodeType: 9, addEventListener() {} } });
  const globals = { window: { HTMLIFrameElement: class {} }, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key); });
  }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    t.after(() => { if (old) require.cache[id] = old; else delete require.cache[id]; });
  }
  type Button = {
    accessibilityLabel: string; 'aria-pressed': boolean; 'aria-expanded'?: boolean; onPress: () => void;
    onFocus: (event: unknown) => void; onKeyDown: (event: unknown) => void;
    style: (state: { pressed: boolean }) => ViewStyle[];
  };
  const buttons = new Map<string, Button>();
  let resize: (width: number) => void;
  mock('react-native', {
    ...native, Text: () => null,
    View({ children, onLayout }: React.PropsWithChildren<{ onLayout?: (event: unknown) => void }>) {
      if (onLayout) resize = width => onLayout({ nativeEvent: { layout: { width } } });
      return children;
    },
    Pressable(props: Button) { buttons.set(props.accessibilityLabel, props); return null; },
  });
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  const { BoardTools, initialBrushes } = require('../BoardTools') as typeof import('../BoardTools');
  const { LanguageContext } = require('../ui') as typeof import('../ui');
  const style = (label: string): ViewStyle => native.StyleSheet.flatten(buttons.get(label)!.style({ pressed: false }));
  let settings: Brushes = initialBrushes;
  async function show(lang: 'ar' | 'en', available: number) {
    buttons.clear();
    await React.act(async () => root.render(React.createElement(LanguageContext.Provider, { value: lang },
      React.createElement(BoardTools, { settings, available, set: next => { settings = next; } }))));
    await React.act(async () => resize(available));
  }
  try {
    for (const lang of ['ar', 'en'] as const) {
      const ar = lang === 'ar';
      const colors = ar ? ['أسود', 'أخضر', 'أزرق', 'بنفسجي', 'أحمر', 'ذهبي', 'فيروزي']
        : ['Black', 'Green', 'Blue', 'Purple', 'Red', 'Gold', 'Teal'];
      const toggleWidth = ar ? 'السُّمك · متوسط' : 'Width · Medium';
      const fine = ar ? 'رفيع' : 'Fine';
      await show(lang, 587);
      assert.ok(buttons.has(fine) && !buttons.has(toggleWidth));
      for (const width of [340, 308, 307, 270, 260]) {
        await show(lang, width);
        assert.equal(buttons.size, 12);
        assert.equal(buttons.get(toggleWidth)!['aria-expanded'], false);
        assert.ok(!buttons.has(fine));
        for (const label of buttons.keys()) {
          assert.ok(Number(style(label).minWidth) >= 44 && Number(style(label).minHeight) >= 44, label);
        }
        for (const label of colors) assert.equal(style(label).flexBasis, width < 308 ? '25%' : 44);
      }
      let focus = '';
      const nodes = colors.map(label => ({
        focus() { focus = label; }, click: buttons.get(label)!.onPress,
        parentElement: { querySelectorAll: (): unknown => nodes },
      }));
      const key = (index: number, key: string) => buttons.get(colors[index])!.onKeyDown({
        currentTarget: nodes[index], key, preventDefault() {},
      });
      key(0, ar ? 'ArrowLeft' : 'ArrowRight');
      assert.equal(focus, colors[1]);
      key(1, 'ArrowDown');
      assert.equal(focus, colors[5]);
      assert.equal(settings.pen.ink, 'ochre');
      await show(lang, 270);
      assert.equal(buttons.get(focus)!['aria-pressed'], true);
      await React.act(async () => buttons.get(focus)!.onFocus({ currentTarget: { matches: () => true } }));
      assert.ok(Number(style(focus).outlineWidth) >= 2);
      await React.act(async () => buttons.get(toggleWidth)!.onPress());
      assert.equal(buttons.get(toggleWidth)!['aria-expanded'], true);
      assert.equal(buttons.size, 16);
      for (const label of buttons.keys()) {
        assert.ok(Number(style(label).minWidth) >= 44 && Number(style(label).minHeight) >= 44, label);
      }
      buttons.get(ar ? 'تظليل' : 'Marker')!.onPress();
      await show(lang, 270);
      assert.equal(buttons.get(ar ? 'أصفر' : 'Yellow')!['aria-pressed'], true);
      buttons.get(colors[2])!.onPress();
      await show(lang, 270);
      buttons.get(fine)!.onPress();
      assert.deepEqual(settings.highlighter, { ink: 'blue', width: 3 });
      await show(lang, 340);
      buttons.get(ar ? 'قلم' : 'Pen')!.onPress();
      await show(lang, 340);
      assert.deepEqual(settings.pen, { ink: 'ochre', width: 6 });
      assert.equal(buttons.get(colors[5])!['aria-pressed'], true);
      assert.equal(buttons.get(ar ? 'متوسط' : 'Medium')!['aria-pressed'], true);
      await React.act(async () => buttons.get(toggleWidth)!.onPress());
      assert.deepEqual(initialBrushes.pen, { ink: 'green', width: 6 });
      settings = initialBrushes;
    }
  } finally {
    await React.act(async () => root.unmount());
  }
});
