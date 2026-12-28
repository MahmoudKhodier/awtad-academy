import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { defaultBook, loadPassage } from '../study';
import { quiet, type Phase } from '../playback';
import type { Language, Notebook } from '../types';
import type { ActionProps } from '../ui';

test('Link practice shows one active count and explains how to earn the next reward', async context => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string };
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    context.after(() => { if (old) require.cache[id] = old; else delete require.cache[id]; });
  }
  mock('react-native', require('react-native-web'));
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  mock('react-native-svg', {
    __esModule: true, default: 'svg', Circle: 'circle', Defs: 'defs', Ellipse: 'ellipse', G: 'g',
    LinearGradient: 'linearGradient', Path: 'path', RadialGradient: 'radialGradient', Rect: 'rect', Stop: 'stop',
  });
  let phase: Phase = 'idle';
  mock('../useRecital', { useRecital: () => ({ state: { phase } }) });
  const ui = require('../ui') as typeof import('../ui');
  const { LanguageContext } = ui;
  const actions = new Map<string, ActionProps>();
  mock('../ui', { ...ui, Action: (props: ActionProps) => {
    actions.set(props.label, props);
    return React.createElement(ui.Action, props);
  } });
  const { LinkPractice } = require('../LinkPractice') as typeof import('../LinkPractice');
  const book = defaultBook({ surah: 67, from: 1, to: 5 });
  const [first, second] = loadPassage(book.position.passage);
  function render(lang: Language, wide: boolean, changes: Partial<Notebook['lanterns']> = {}) {
    actions.clear();
    const html = renderToStaticMarkup(React.createElement(LanguageContext.Provider, { value: lang },
      React.createElement(LinkPractice, {
        book: { ...book, lanterns: { ...book.lanterns, ...changes } }, wide, pickerOpen: false,
        edit: () => assert.fail('Rendering must not change progress'), onRead: () => {},
      })));
    const text = html.replace(/<[^>]*>/g, '');
    assert.equal(text.match(/[٠-٧] من [١٣٥٧]|[0-7] of [1357]/g)?.length, 1);
    assert.match(html, /data-testid="learn-link-progress"[^>]*>/);
    return { html, text };
  }
  await context.test('a fresh pair, saved modes and offline verses on phone and desktop', () => {
    const counts = { '67:1': 1, '67:1+': 2 };
    for (const wide of [false, true]) for (const lang of ['ar', 'en'] as const) {
      const ar = lang === 'ar';
      const pair = render(lang, wide);
      assert.equal(actions.get(ar ? 'ردّدت بنفسي' : 'I recited it')?.tone, 'link');
      assert.equal(actions.get(ar ? 'استمع وردّد' : 'Listen and repeat')?.tone, 'listenOutline');
      assert.equal(pair.html.match(/role="radio"/g)?.length, 2);
      assert.ok(pair.html.indexOf('learn-link-modes') < pair.html.indexOf('learn-link-reference'));
      assert.ok(pair.html.indexOf('learn-lantern-scene') < pair.html.indexOf('learn-link-progress'));
      assert.ok(pair.text.includes(ar ? 'تكرار الآيتين · ٠ من ٣' : 'Both ayahs · 0 of 3'));
      assert.ok(pair.text.includes(ar ? 'ردّد الآيتين واضغط «ردّدت بنفسي» لإضاءة فانوس' : 'Recite both. Tap “I recited it” to light a lantern'));
      assert.ok(pair.text.includes(first.text) && pair.text.includes(second.text));
      const single = render(lang, wide, { pair: false, counts }).text;
      assert.ok(single.includes(ar ? 'تكرار الآية · ١ من ٣' : 'One ayah · 1 of 3'));
      assert.ok(single.includes(ar ? 'ردّد الآية واضغط' : 'Recite the ayah. Tap'));
      assert.ok(single.includes(first.text) && !single.includes(second.text));
      assert.ok(render(lang, wide, { counts }).text.includes(ar ? '٢ من ٣' : '2 of 3'));
    }
  });
  await context.test('audio credits a whole pair, paused audio can resume and failed audio allows manual practice', () => {
    for (phase of ['loading', 'playing'] as const) {
      assert.match(render('ar', false).text, /يضيء فانوس بعد الآيتين/);
      assert.match(render('en', true, { pair: false }).text, /A lantern lights up after the ayah/);
      assert.equal(actions.get('I recited it')?.disabled, true);
      assert.equal(actions.get(phase === 'playing' ? 'Pause' : 'Cancel loading')?.tone, 'audio');
    }
    phase = 'paused';
    assert.match(render('en', false).text, /Tap “Resume”/);
    assert.equal(actions.get('Resume')?.tone, 'audio');
    phase = 'error';
    assert.match(render('ar', false).text, /اضغط «ردّدت بنفسي»/);
    assert.equal(actions.get('ردّدت بنفسي')?.tone, 'link');
    assert.equal(actions.get('ردّدت بنفسي')?.disabled, false);
    phase = 'idle';
  });
  await context.test('other recitation controls retain their existing primary and secondary treatments', () => {
    const { ReciteButton } = require('../Recite') as typeof import('../Recite');
    const noop = () => {};
    const recital = { state: quiet, start: noop, stop: noop, pause: noop, resume: noop };
    for (const primary of [false, true]) {
      renderToStaticMarkup(React.createElement(ReciteButton, { recital, primary, label: 'Listen', onPlay: noop }));
      assert.equal(actions.get('Listen')?.tone, primary ? 'audio' : 'soft');
    }
  });
  await context.test('a completed round, alternative scenes and the last ayah give appropriate instructions', () => {
    const complete = render('en', false, { counts: { '67:1+': 3 } }).text;
    assert.match(complete, /You made it!Continue to next ayah/);
    assert.doesNotMatch(complete, /I recited it/);
    for (const scene of ['stars', 'flowers', 'palms'] as const) {
      assert.doesNotMatch(render('en', false, { scene }).text, /lantern/i);
    }
    book.position.key = '67:5';
    const last = render('en', false);
    assert.match(last.html, /learn-link-single-only/);
    assert.doesNotMatch(last.html, /role="radio"/);
    assert.match(last.text, /Recite the ayah/);
  });
});
