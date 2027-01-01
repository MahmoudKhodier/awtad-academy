import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  ArrowLeft, ArrowRight, Award, BookOpenCheck, Check, Gamepad2, Highlighter, LockKeyhole, Play,
} from 'lucide-react-native';
import { getAyahByKey } from '../../packages/quran';
import { Action, AlertNote, Card, Choice, color, Label, Line, Row, SmallTitle, useUI } from './ui';
import { ayahName, loadPassage, surahName } from './study';
import { beginRecall, createQuiz, exercises, gameCounts, passagePractice, questionIndex, quizQuestions } from './rounds';
import { GameArt } from './GameArt';
import { gameNames } from './gameNames';
import type { Game, Language, LearningMark, Notebook, Practice } from './types';
import { collectMarks } from './marks';
import { beginMatch } from './matching';
import { themed, pick } from '../ui/palette';

const games: Record<Game, { ar: string; en: string; arHint: string; enHint: string }> = {
  match: {
    ar: gameNames.match[0], en: gameNames.match[1],
    arHint: 'صِل بداية الآية بنهايتها.', enHint: 'Match each opening to its ending.',
  },
  missing: {
    ar: gameNames.missing[0], en: gameNames.missing[1],
    arHint: 'اختر الكلمة التي غُطيت في الآية.', enHint: 'Find the word hidden in the ayah.',
  },
  order: {
    ar: gameNames.order[0], en: gameNames.order[1],
    arHint: 'المس الآيات بالترتيب كما في المصحف.', enHint: 'Tap the ayahs in Quran order.',
  },
  next: {
    ar: gameNames.next[0], en: gameNames.next[1],
    arHint: 'اقرأ الآية ثم اختر الآية التي تليها.', enHint: 'Read the ayah and choose what follows.',
  },
  listen: {
    ar: gameNames.listen[0], en: gameNames.listen[1],
    arHint: 'استمع أو أظهر نص الآية، ثم اختر الآية التالية.', enHint: 'Listen or show the ayah, then choose what follows.',
  },
};

export function gameTitle(exercise: Game, lang: Language) { return games[exercise][lang]; }

/** A paused round can belong to a different passage from the one open now. */
export function PracticeDetails({ round, compact = false }: { round: Practice; compact?: boolean }) {
  const { lang, t, n } = useUI();
  const deck = useMemo(() => round.kind === 'quiz' ? quizQuestions(round) : [], [round]);
  const question = round.kind === 'quiz' ? deck[questionIndex(round)] : undefined;
  const key = round.kind === 'recall' ? round.pending[0] : question?.promptKey ?? question?.targetKey;
  const verse = key && getAyahByKey(key);
  // Keep both the card pairing and the first ayah in an ordering question hidden.
  const reference = round.kind === 'match'
    ? [...new Set(round.openings.map(k => getAyahByKey(k)!.surah))].sort((a, b) => a - b)
      .map(id => surahName(id, lang)).join(t('، ', ', '))
    : verse && (question?.mode === 'order' ? surahName(verse.surah, lang) : ayahName(verse, lang));
  const title = round.kind === 'recall' ? t('مراجعة من الذاكرة', 'Memory practice')
    : gameTitle(round.kind === 'match' ? 'match' : round.exercise, lang);
  return (
    <View style={{ flexShrink: 1, minWidth: 0 }}>
      <Label weight="bold" size={compact ? 14 : 16} title ink={round.kind === 'recall' ? color.forest : color.playInk}>{title}</Label>
      {reference && <Label size={14} ink={color.ink}>{reference}</Label>}
      {!compact && <Label weight="medium" size={14} ink={color.muted}>
        {round.kind === 'quiz' ? t('السؤال ', 'Question ') + n(questionIndex(round) + 1) + t(' من ', ' of ') + n(deck.length)
          : round.kind === 'match' ? t('الأزواج ', 'Pairs ') + n(round.matched.length) + t(' من ', ' of ') + n(round.openings.length)
          : t('أتقنت ', 'Mastered ') + n(round.mastered.length) + t(' من ', ' of ') + n(round.pending.length + round.mastered.length)}
      </Label>}
    </View>
  );
}

export function Games({ book, wide, onActivity, teacher, onStart, onResume, onChoose, practiceOpen, initialGame = 'missing' }: {
  book: Notebook; wide: boolean; practiceOpen: boolean; onStart: (session: Practice) => void;
  initialGame?: Game;
  onActivity: (mode: 'read' | 'hidden' | 'tafsir') => void;
  teacher: readonly LearningMark[];
  onResume: () => void; onChoose: () => void;
}) {
  const { ar, row, lang, t, n } = useUI();
  const [selected, select] = useState<Game>(initialGame);
  const [questions, setQuestions] = useState(5);
  const [pairs, setPairs] = useState(3);
  const [seed, setSeed] = useState(Date.now);
  const matching = selected === 'match';
  const preferred = matching ? pairs : questions;
  const verses = useMemo(() => loadPassage(book.position.passage), [book.position.passage]);
  const { available, options, count } = useMemo(() => gameCounts(verses, selected, preferred, seed),
    [verses, selected, preferred, seed]);
  const limitLabel = t('المتاح في وردك ' + n(available), n(available) + ' available');
  const locked = options.find(value => value > available);
  const moreHint = !available || !locked ? undefined : matching
    ? t('لأزواج أكثر، اختر وردًا أطول', 'For more pairs, choose a longer passage')
    : t('لأسئلة أكثر، اختر وردًا أطول', 'For more questions, choose a longer passage');
  function countLabel(value: number) {
    return matching
      ? t('عدد الأزواج ' + n(value), n(value) + ' pairs')
      : t('عدد الأسئلة ' + n(value), n(value) + (value === 1 ? ' question' : ' questions'));
  }
  function start() {
    const round = selected === 'match' ? beginMatch(verses, count) : createQuiz(verses, selected, count, seed);
    if (round?.kind === 'quiz') setSeed(Date.now());
    if (round) onStart(round);
  }
  const latest = book.latest;
  const first = latest && getAyahByKey(latest.first);
  const last = latest && getAyahByKey(latest.last);
  const paused = practiceOpen ? undefined : book.practice;
  const { quiz, recallKeys } = useMemo(() => passagePractice(verses, collectMarks(book, teacher), questions, seed),
    [verses, book.words, book.difficult, book.mastered, teacher, questions, seed]);
  const reviewSubset = recallKeys.length > 0 && recallKeys.length < verses.length;
  const reviewPassage = () => onStart(beginRecall(verses.map(v => v.key)));
  const repeatedOrder = !available && selected === 'order' && verses.some((v, i) =>
    i > 0 && v.surah === verses[i - 1].surah && v.ayah === verses[i - 1].ayah + 1);
  return (
    <View style={{ gap: 14 }}>
      {paused && (
        <Card style={{ backgroundColor: paused.kind === 'recall' ? color.mint : color.lilac, padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <PracticeDetails round={paused} />
            <Action label={t('أكمل التدريب', 'Resume')} icon={Play} onPress={onResume} compact
              style={{ flexShrink: 0 }}
              tone={paused.kind === 'recall' ? 'primary' : 'play'} />
          </Row>
        </Card>
      )}
      <View style={{ flexDirection: wide ? row : 'column', gap: 14, alignItems: wide ? 'flex-start' : 'stretch' }}>
        <Card style={{ flex: wide ? 1 : undefined, gap: wide ? 12 : 9, padding: wide ? 16 : 12, borderColor: color.playLine }}>
          <Row gap={7}>
            <Gamepad2 color={color.play} size={24} />
            <Label size={19} weight="bold" title ink={color.playInk}>{t('اختر لعبة', 'Choose a game')}</Label>
          </Row>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('اختر لعبة', 'Choose a game')} style={{ gap: wide ? 7 : 5 }}>
            {([exercises[0], 'match', ...exercises.slice(1)] as Game[]).map(id => (
              <Choice key={id} gameArt={<GameArt game={id} size={wide ? 50 : 40} />} title={gameTitle(id, lang)}
                subtitle={wide || selected === id ? (ar ? games[id].arHint : games[id].enHint) : undefined}
                selected={selected === id} onPress={() => select(id)} />
            ))}
          </View>
          <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
            <Label size={14} weight="bold">{matching ? t('عدد الأزواج', 'Pairs') : t('عدد الأسئلة', 'Questions')}</Label>
            {moreHint && <Label size={14} ink={color.muted} weight="medium" live>{moreHint}</Label>}
          </Row>
          <Row wrap gap={6}>
            {options.map(v => v > available ? (
              <Pressable key={v} disabled accessibilityRole="button" accessibilityState={{ disabled: true }}
                accessibilityLabel={t(countLabel(v) + ' غير متاح. ' + limitLabel,
                  countLabel(v) + ' unavailable. ' + limitLabel + ' for this passage.')}
                style={[styles.count, styles.locked, { flexDirection: row }]}>
                <LockKeyhole size={16} color={color.muted} />
                <Label size={14} ink={color.muted} weight="medium" center>{n(v)}</Label>
              </Pressable>
            ) : (
              <Action key={v} label={n(v)} fill compact icon={v === count ? Check : undefined} checked={v === count}
                style={styles.count}
                tone={v === count ? 'picked' : 'playSoft'} onPress={() => {
                  if (v !== count) matching ? setPairs(v) : setQuestions(v);
                }} />
            ))}
          </Row>
          {available ? (
            <Action icon={ar ? ArrowLeft : ArrowRight} tone={paused ? 'playSoft' : 'play'} label={t('ابدأ اللعبة', 'Start game')}
              onPress={start} />
          ) : (
            <>
              <AlertNote warning>{repeatedOrder
                ? t('لهذه البطاقات أكثر من ترتيب صحيح. جرّب «' + games.next.ar + '».',
                  'These cards have more than one correct order. Try “' + games.next.en + '”')
                : matching
                ? t('تحتاج اللعبة إلى آيتين لكل بداية منهما نهاية واحدة فقط.', 'Each opening needs just one matching ending. Choose at least two such ayahs.')
                : selected === 'missing'
                ? t('اختر آية فيها كلمتان مختلفتان على الأقل.', 'Select an ayah with at least two different words.')
                : t('اختر آيتين متتاليتين على الأقل من سورة واحدة.', 'Choose at least two consecutive ayahs from one surah.')}</AlertNote>
              <Action icon={BookOpenCheck} label={t('راجع الورد', 'Review passage')} onPress={reviewPassage} tone="play" />
              <Action label={t('اختيار آيات أخرى', 'Choose other ayahs')} onPress={onChoose} tone="playSoft" />
            </>
          )}
        </Card>
        <View style={{ width: wide ? 292 : undefined, gap: 12 }}>
          <Card>
            <SmallTitle>{t('تدريبات على الورد', 'Passage activities')}</SmallTitle>
            <Action compact label={t('إخفاء الكلمات للتسميع', 'Reveal words as you recite')} tone="soft" onPress={() => onActivity('hidden')} />
            <Row wrap gap={6}>
              <Action compact fill label={t('اقرأ واستمع', 'Read and listen')} onPress={() => onActivity('read')} />
              <Action compact fill label={t('التفسير الميسّر', 'Tafsir')} onPress={() => onActivity('tafsir')} />
            </Row>
          </Card>
          {(quiz || reviewSubset) && (
            <Card>
              <Row>
                <Highlighter color={color.honey} size={21} />
                <SmallTitle>{t('علامات المراجعة في وردك', 'Marked in this passage')}</SmallTitle>
              </Row>
              {quiz && <Action label={t('راجع الكلمات', 'Practise marked words')} tone="playSoft"
                onPress={() => { setSeed(Date.now()); onStart(quiz); }} />}
              {reviewSubset && <Action label={t('راجع الآيات المعلّمة', 'Review marked ayahs')} tone="soft"
                onPress={() => onStart(beginRecall(recallKeys))} />}
            </Card>
          )}
          {!!available && <Card>
            <Row>
              <BookOpenCheck color={color.action} size={21} />
              <SmallTitle>{t('مراجعة من الذاكرة', 'Memory practice')}</SmallTitle>
            </Row>
            <Label size={14} ink={color.muted}>{t(
              'سمّع كل آية ثم اكشفها. نعيد لك الآيات التي تختارها حتى تتقنها.',
              'Recite, then reveal each ayah. Practise any tricky ayah again until you know it.',
            )}</Label>
            <Action label={t('راجع الورد', 'Review passage')} tone="soft" onPress={reviewPassage} />
          </Card>}
          {latest && first && last && (
            <Card>
              <Row>
                <View style={styles.medal}><Award size={23} color={color.honey} /></View>
                <SmallTitle>{t('آخر نتيجة', 'Latest result')}</SmallTitle>
              </Row>
              <Line />
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Label weight="medium">{gameTitle(latest.exercise, lang)}</Label>
                  <Label size={14} ink={color.muted}>
                    {surahName(first.surah, lang) + ' ' + n(first.ayah)}
                    {first.key !== last.key && t(' إلى ', ' to ') +
                      (last.surah === first.surah ? '' : surahName(last.surah, lang) + ' ') + n(last.ayah)}
                  </Label>
                </View>
                <Label weight="bold" ink={color.playInk} size={21}>{n(latest.correct) + ' / ' + n(latest.total)}</Label>
              </Row>
            </Card>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  count: { minWidth: 46, paddingHorizontal: 2, gap: 3 },
  locked: {
    flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: pick('#F1F4F7','#1F2C3A'), borderRadius: 13, borderWidth: 1, borderColor: color.line,
  },
  medal: { backgroundColor: color.cream, borderRadius: 20, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
}));
