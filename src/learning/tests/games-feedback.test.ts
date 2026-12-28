import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { getAyahByKey } from '../../../packages/quran';
import { gameNames } from '../gameNames';
import { beginMatch, matchFragments } from '../matching';
import { defaultBook, loadPassage, restoreBook } from '../study';
import type { Game, Language, LearningProgress, MatchSide, Notebook, Practice } from '../types';

// Render the real chooser, sheet and labels in memory, retaining only their
// button callbacks. There is no browser, audio device, account or store.
test('game entry and memory feedback in both languages on a narrow screen', async t => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string };
  const native = require('react-native-web');
  type Button = {
    accessibilityLabel: string; testID?: string; 'aria-checked'?: boolean; 'aria-pressed'?: boolean;
    disabled?: boolean; onPress: () => void;
  };
  const buttons = new Map<string, Button>();
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    t.after(() => { if (old) require.cache[id] = old; else delete require.cache[id]; });
  }
  mock('react-native', {
    ...native, useWindowDimensions: () => ({ width: 320, height: 568, fontScale: 1 }),
    Modal: ({ children }: React.PropsWithChildren) => children,
    Pressable(props: Button) {
      buttons.set(props.testID ?? props.accessibilityLabel, props);
      return React.createElement(native.Pressable, props);
    },
  });
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }));
  mock('../GameArt', { GameArt: () => null, GameReward: () => null });
  mock('react-native-svg', { __esModule: true, default: () => null });
  const { LanguageContext } = require('../ui') as typeof import('../ui');
  const { Games } = require('../Games') as typeof import('../Games');
  const { MatchSheet } = require('../MatchSheet') as typeof import('../MatchSheet');
  function render(lang: Language, node: React.ReactNode) {
    buttons.clear();
    return renderToStaticMarkup(React.createElement(LanguageContext.Provider, { value: lang }, node));
  }
  function press(label: string) {
    const button = buttons.get(label);
    assert.ok(button && !button.disabled, label);
    button.onPress();
  }
  for (const lang of ['en', 'ar'] as const) {
    const ar = lang === 'ar';
    const tLabel = (arabic: string, english: string) => ar ? arabic : english;
    const assignment = { surah: 67, from: 1, to: 5 };
    await t.test(lang + ' search preselects exactly one game and waits for Start', () => {
      for (const game of Object.keys(gameNames) as Game[]) {
        const starts: Practice[] = [];
        render(lang, React.createElement(Games, {
          initialGame: game, book: defaultBook(assignment), teacher: [], wide: false, practiceOpen: false,
          onActivity() {}, onChoose() {}, onResume() {}, onStart: round => starts.push(round),
        }));
        const checked = [...buttons.values()].filter(b => b['aria-checked']).map(b => b.accessibilityLabel);
        assert.deepEqual(checked, [gameNames[game][ar ? 0 : 1]]);
        assert.equal(starts.length, 0);
        press(tLabel('ابدأ اللعبة', 'Start game'));
        assert.equal(starts.length, 1);
        assert.equal(starts[0].kind === 'quiz' ? starts[0].exercise : starts[0].kind, game);
      }
    });

    await t.test(lang + ' only the current passage supplies review actions, including unavailable games', () => {
      const starts: Practice[] = [];
      function show(book: Notebook, initialGame: Game = 'missing') {
        return render(lang, React.createElement(Games, {
          initialGame, book, wide: false, practiceOpen: false,
          teacher: [{ surah: 1, ayah: 3, word: 2, status: 'practice' }],
          onActivity() {}, onChoose() {}, onResume() {}, onStart: round => starts.push(round),
        }));
      }
      const words = tLabel('راجع الكلمات', 'Practise marked words');
      const ayahs = tLabel('راجع الآيات المعلّمة', 'Review marked ayahs');
      const book = defaultBook(assignment);
      show(book);
      assert.ok(!buttons.has(words) && !buttons.has(ayahs));
      book.difficult = ['67:2', '1:1'];
      book.words = [{ surah: 67, ayah: 3, word: 9, status: 'practice' }];
      show(book);
      press(words);
      press(ayahs);
      assert.ok(starts[0].kind === 'quiz' && starts[1].kind === 'recall');
      assert.deepEqual(starts[0].wordNumbers, { '67:3': [9] });
      assert.deepEqual(starts[1].pending, ['67:2']);
      const html = show(defaultBook({ surah: 55, from: 16, to: 18 }), 'order');
      assert.ok(html.includes(tLabel('أكثر من ترتيب صحيح', 'more than one correct order')));
      assert.ok(!buttons.has(tLabel('ابدأ اللعبة', 'Start game')));
      press(tLabel('راجع الورد', 'Review passage'));
      assert.ok(starts[2].kind === 'recall');
      assert.deepEqual(starts[2].pending, ['55:16', '55:17', '55:18']);
    });

    await t.test(lang + ' a miss teaches the first card, survives reload and replays only the confused pair of ayahs', () => {
      let book = defaultBook(assignment);
      const start = beginMatch(loadPassage(book.position.passage), 3, () => 0.32)!;
      const [a, b, c] = start.openings;
      const first = ar ? 'openings' : 'endings';
      const second = ar ? 'endings' : 'openings';
      book.practice = start;
      const events: LearningProgress[] = [];
      function show() {
        assert.ok(book.practice?.kind === 'match');
        return render(lang, React.createElement(MatchSheet, {
          round: book.practice, edit: change => { book = change(book); },
          onClose() {}, onProgress: event => events.push(event),
        }));
      }
      function id(side: MatchSide, key: string) {
        assert.ok(book.practice?.kind === 'match');
        return 'learn-match-' + side + '-' + book.practice[side].indexOf(key);
      }
      const before = show();
      const verse = getAyahByKey(a)!;
      assert.ok(!before.includes(matchFragments(verse)![first]));
      press(id(first, a));
      show();
      press(id(second, c));
      book = restoreBook(JSON.parse(JSON.stringify(book)), assignment);
      const correction = show();
      assert.ok(correction.includes('learn-match-correction'));
      assert.ok(correction.replace(/<[^>]*>/g, '').includes(verse.text));
      const answer = correction.match(/data-testid="learn-match-answer"[^>]*>([^<]+)</)?.[1];
      assert.equal(answer, matchFragments(verse)![second]);
      assert.ok(!correction.includes(getAyahByKey(c)!.text));
      assert.ok(correction.includes('aria-live="polite"'));
      assert.ok(buttons.get(id(first, a))!.accessibilityLabel.includes(tLabel('ليستا زوجًا', 'Not a match')));
      assert.equal(events.length, 0);
      press(tLabel('جرّب مرة أخرى', 'Try again'));
      assert.ok(!show().includes('learn-match-correction'));
      assert.equal(buttons.get(id(first, a))!['aria-pressed'], true);
      press(id(second, a));
      for (const key of [b, c]) {
        show();
        press(id('openings', key));
        show();
        press(id('endings', key));
      }
      // A late duplicate activation of the last card cannot report twice.
      press(id('endings', c));
      assert.deepEqual(events.map(e => e.score), [75]);
      const summary = show();
      assert.equal(summary.split(tLabel('للمراجعة', 'Practise again')).length - 1, 2);
      const oldScore = book.latest;
      press(tLabel('أعد الأزواج الصعبة', 'Retry missed pairs'));
      assert.ok(book.practice?.kind === 'match');
      assert.deepEqual(new Set(book.practice.openings), new Set([a, c]));
      assert.equal(book.practice.attempts, 0);
      assert.deepEqual(book.latest, oldScore);
      assert.deepEqual(events.map(e => e.score), [75]);
      assert.deepEqual([book.words, book.read, book.difficult, book.mastered], [[], [], [], []]);
      for (const key of [a, c]) {
        show();
        press(id('openings', key));
        show();
        press(id('endings', key));
      }
      show();
      assert.deepEqual(events.map(e => e.score), [75, 100]);
      assert.ok(!buttons.has(tLabel('أعد الأزواج الصعبة', 'Retry missed pairs')));
      press(tLabel('إنهاء اللعبة', 'Finish game'));
      assert.equal(book.practice, undefined);
    });
  }
});
