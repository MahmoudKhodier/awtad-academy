import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { defaultBook, loadPassage } from '../study';
import { beginRecall, createQuiz } from '../rounds';
import { beginMatch } from '../matching';
import type { Language, Practice } from '../types';

test('the chooser explains how to unlock more questions and marks only unavailable sizes', t => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string };
  function replace(name: string, exports?: unknown) {
    const id = require.resolve(name), previous = require.cache[id];
    if (exports === undefined) delete require.cache[id];
    else require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    t.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id]; });
  }
  replace('react-native', require('react-native-web'));
  replace('lucide-react-native', new Proxy({}, { get: (_, name) => () => name === 'LockKeyhole' ? 'LOCK' : null }));
  replace('../GameArt', { GameArt: () => null });
  // Other component tests may have loaded these with different native primitives.
  replace('../ui');
  replace('../Games');
  const { LanguageContext } = require('../ui') as typeof import('../ui');
  const { Games, PracticeDetails } = require('../Games') as typeof import('../Games');
  function preview(round: Practice, lang: Language = 'en') {
    const html = renderToStaticMarkup(React.createElement(LanguageContext.Provider, { value: lang },
      React.createElement(PracticeDetails, { round })));
    return html.replace(/<[^>]*>/g, ' ');
  }
  const verses = loadPassage({ kind: 'range', surah: 67, from: 1, to: 5 });
  const recall = beginRecall(['67:3', '67:5']);
  assert.match(preview(recall), /Memory practice.*Al-Mulk · Ayah 3.*Mastered 0 of 2/);
  assert.match(preview(recall, 'ar'), /مراجعة من الذاكرة.*الملك · الآية ٣.*أتقنت ٠ من ٢/);
  const order = preview(createQuiz(verses, 'order', 3, 524));
  assert.match(order, /Put ayahs in order.*Al-Mulk.*Question 1 of 3/);
  const match = preview(beginMatch(verses, 3, () => 0.4)!);
  assert.match(match, /Memory match.*Al-Mulk.*Pairs 0 of 3/);
  for (const text of [order, match]) {
    assert.doesNotMatch(text, /Ayah \d/);
    for (const verse of verses) assert.ok(!text.includes(verse.text));
  }
  function render(lang: Language, to: number, surah = 67) {
    return renderToStaticMarkup(React.createElement(LanguageContext.Provider, { value: lang },
      React.createElement(Games, {
        book: defaultBook({ surah, from: 1, to }), wide: false, practiceOpen: false, teacher: [],
        onActivity() {}, onResume() {}, onChoose() {}, onStart() {},
      })));
  }
  for (const lang of ['en', 'ar'] as const) {
    const html = render(lang, 5);
    const ar = lang === 'ar';
    const first = html.indexOf(ar ? 'aria-label="٣"' : 'aria-label="3"');
    const count = html.indexOf(ar ? 'عدد الأسئلة' : 'Questions');
    const limit = html.indexOf(ar ? 'لأسئلة أكثر، اختر وردًا أطول' : 'For more questions, choose a longer passage');
    assert.ok(count >= 0 && count < first && limit >= 0 && limit < first);
    assert.match(html, ar ? /aria-label="٥"[^>]+aria-pressed="true"/ : /aria-label="5"[^>]+aria-pressed="true"/);
    assert.equal(html.match(/role="radio"/g)?.length, 5);
    assert.equal(html.match(/LOCK/g)?.length, 1);
    const locked = html.match(/<[^>]+aria-disabled="true"[^>]*>/g) ?? [];
    assert.equal(locked.length, 1);
    assert.match(locked[0], ar ? /١٠ غير متاح.*المتاح في وردك ٥/ : /10 questions unavailable.*5 available/);
  }
  const four = render('en', 4);
  assert.match(four, /aria-label="4"[^>]+aria-pressed="true"/);
  assert.equal(four.match(/LOCK/g)?.length, 2);
  const full = render('en', 10);
  assert.match(full, /Questions.*aria-label="5"[^>]+aria-pressed="true".*aria-label="10"/);
  assert.doesNotMatch(full, /choose a longer passage/);
  assert.doesNotMatch(full, /LOCK/);
  const empty = render('en', 1, 2);
  assert.match(empty, /0 available.*Choose other ayahs/);
  assert.doesNotMatch(empty, /Start game/);
  assert.equal(empty.match(/LOCK/g)?.length, 3);
});
