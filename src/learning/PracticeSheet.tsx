import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ArrowLeft, ArrowRight, Check, CheckCheck, CircleAlert, CircleCheck, Eye, RotateCcw,
  Star, Undo2,
} from 'lucide-react-native';
import { checkAnswer, getAyah, getAyahByKey, spokenWords, type Ayah, type Question } from '../../packages/quran';
import { Action, AlertNote, Card, color, Label, Line, Row, Sheet, SmallTitle, useUI, Verse, webPressed } from './ui';
import { ReciteButton } from './Recite';
import { useRecital, type Recital } from './useRecital';
import { ayahName, surahName } from './study';
import { gameTitle } from './Games';
import { GameArt, GameReward } from './GameArt';
import { rateAyah, rateQuestion } from './marks';
import {
  canCheck, chooseOption, continueQuiz, questionIndex, quizQuestions, recall, result,
  retryMistakes, submitOption,
} from './rounds';
import type { Edit } from './useDocument';
import type { LearningProgress, Notebook, QuizRound, RecallRound } from './types';
import { themed, pick } from '../ui/palette';

interface PracticeProps {
  reciterId: string;
  edit: Edit<Notebook>;
  onProgress?: (event: LearningProgress) => void;
  onClose: () => void;
}

export function QuizSheet({ round, edit, onClose, reciterId, onProgress }: PracticeProps & { round: QuizRound }) {
  const { ar, lang, n, t } = useUI();
  const { exercise, keys, seed, retry, count } = round;
  const questions = useMemo(() => quizQuestions(round), [keys, exercise, seed, retry, count, round.wordNumbers]);
  const grade = result(round, questions);
  const index = questionIndex(round);
  const question = questions[index];
  const finished = !question;
  const last = round.answers.length === questions.length;
  const recital = useRecital(reciterId);
  const [hint, setHint] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const submitting = useRef(false);

  function update(next: QuizRound) {
    if (next !== round) edit(v => ({ ...v, practice: next }));
  }

  function choose(idx: number) {
    if (question) update(chooseOption(round, question, idx));
  }

  function check() {
    if (!question || submitting.current || !canCheck(round, question)) return;
    submitting.current = true;
    recital.stop();
    const next = submitOption(round, question);
    const right = checkAnswer(question, round.selection);
    const score = result(next, questions);
    const completed = next.answers.length === questions.length;
    const first = getAyahByKey(keys[0])!;
    const final = getAyahByKey(keys[keys.length - 1])!;
    edit(v => ({
      ...rateQuestion(v, question, right),
      practice: next,
      latest: completed ? {
        exercise, first: first.key, last: final.key, correct: score.correct, total: score.total,
      } : v.latest,
    }));
    if (completed) {
      const context = first.surah === final.surah ? surahName(first.surah, lang)
        : surahName(first.surah, lang) + t(' إلى ', ' to ') + surahName(final.surah, lang);
      onProgress?.({ type: 'quiz', label: gameTitle(exercise, lang) + ' · ' + context, score: score.percent });
    }
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function next() {
    if (!round.checked) return;
    submitting.current = false;
    recital.stop();
    setHint(false);
    update(continueQuiz(round));
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function close() {
    if (last) edit(v => ({ ...v, practice: undefined }));
    onClose();
  }

  function retryErrors() {
    submitting.current = false;
    setHint(false);
    update(retryMistakes(round, grade.mistakes));
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  useEffect(() => {
    if (Platform.OS !== 'web' || !question) return;
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (/^[1234١٢٣٤]$/.test(e.key)) {
        const option = (e.key.charCodeAt(0) & 15) - 1;
        if (round.checked || option >= question.options.length) return;
        e.preventDefault();
        // Enter after a number key should check the answer, even if the modal
        // initially focused Close or the learner just listened to a prompt.
        scroll.current?.getScrollableNode()?.focus({ preventScroll: true });
        choose(option);
      } else if (e.key === 'Enter' && !(e.target as HTMLElement | null)?.closest?.('button, a, input, textarea, [role="button"]')) {
        e.preventDefault();
        if (round.checked) next();
        else check();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const prompt = question && getAyahByKey(question.promptKey ?? question.targetKey)!;
  const hidden = exercise === 'listen' && !round.checked && !hint;
  const ordering = exercise === 'order';
  const ready = question && canCheck(round, question);
  const title = gameTitle(exercise, lang);

  const footer = finished ? (
    <View style={{ gap: 7 }}>
      {grade.mistakes.length > 0 && <Action label={t('أعد الأسئلة الصعبة', 'Retry missed questions')}
        icon={RotateCcw} onPress={retryErrors} tone="play" />}
      <Action label={t('إنهاء اللعبة', 'Finish game')} icon={Check} onPress={close}
        tone={grade.mistakes.length ? 'playSoft' : 'play'} />
    </View>
  ) : round.checked ? (
    <Action label={last ? t('اعرض النتيجة', 'See results') : t('السؤال التالي', 'Next question')}
      onPress={next} icon={ar ? ArrowLeft : ArrowRight} tone="play" />
  ) : (
    <Row>
      {ordering && (
        <Action icon={Undo2} disabled={!round.selection.length} label={t('تراجع', 'Undo')} compact
          onPress={() => update({ ...round, selection: round.selection.slice(0, -1) })} />
      )}
      <Action label={t('تحقّق من الإجابة', 'Check answer')} onPress={check} icon={Check}
        tone="play" disabled={!ready} fill />
    </Row>
  );

  return (
    <Sheet title={title} gameArt={<GameArt game={exercise} />} subheading={finished ? t('نتيجة التدريب', 'Your result')
      : t('السؤال ', 'Question ') + n(index + 1) + t(' من ', ' of ') + n(questions.length)}
      onClose={close} footer={footer} scrollRef={scroll} width={720}>
      {finished ? (
        <Summary correct={grade.correct} total={grade.total}
          mistakes={grade.mistakes.map(i => questions[i])} />
      ) : (
        <>
          {!round.checked && (
            <Label weight="medium" ink={color.ink}>
              {ordering ? t('المس الآيات بالترتيب من الأولى للأخيرة.', 'Tap the ayahs in the order they appear.')
                : exercise === 'missing' ? t('اختر الكلمة المخفية.', 'Choose the hidden word.')
                  : exercise === 'listen' ? t('استمع واختر الآية التي تليها.', 'Listen, then choose what comes next.')
                    : t('اختر الآية التي تلي هذه الآية.', 'Choose the ayah that comes next.')}
            </Label>
          )}
          {!ordering && !round.checked && (
            <Card style={styles.prompt}>
              <Label size={14} weight="medium" ink={color.muted} center>{ayahName(prompt, lang)}</Label>
              {!hidden && <Verse size={25} center>{question.mode === 'missing'
                ? question.prompt.split(/(…)/).map((part, i) => part === '…'
                  ? <Text key={i} style={styles.gap}>{part}</Text> : part)
                : question.prompt}</Verse>}
              {exercise !== 'missing' && (
                <ReciteButton compact primary={hidden} recital={recital} label={t('استمع للآية', 'Listen to the ayah')}
                  onPlay={() => recital.start([prompt])} />
              )}
              {hidden && <Action label={t('أظهر نص الآية', 'Show the ayah')} icon={Eye}
                compact onPress={() => setHint(true)} tone="quiet" />}
            </Card>
          )}
          {round.checked ? (
            <Explanation question={question} selection={round.selection} recital={recital} />
          ) : (
            <View style={{ gap: 8 }}>
              {question.options.map((option, idx) => (
                <Answer key={idx} id={idx} text={option} position={round.selection.indexOf(idx)}
                  ordered={ordering} onPress={() => choose(idx)} />
              ))}
            </View>
          )}
          {ordering && !round.checked && (
            <Label center size={14} ink={color.muted} live>
              {n(round.selection.length) + t(' من ', ' of ') + n(question.answer.length)}
            </Label>
          )}
        </>
      )}
    </Sheet>
  );
}

function Answer({ text, id, position, ordered, onPress }: {
  text: string; id: number; position: number; ordered: boolean; onPress: () => void;
}) {
  const { row, n, t } = useUI();
  const [focused, setFocused] = useState(false);
  const chosen = position >= 0;
  const number = ordered ? (chosen ? n(position + 1) : '') : n(id + 1);
  const label = (ordered && chosen ? t('الترتيب ', 'Position ') : '') + (number ? number + ' ' : '') + text;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: chosen }}
      accessibilityLabel={Platform.OS === 'web' ? undefined : label}
      {...webPressed(chosen)}
      onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.answer, { flexDirection: row }, chosen && styles.chosen,
        focused && { borderColor: color.focus }, pressed && { opacity: 0.7 },
      ]}>
      <View style={[styles.number, chosen && { backgroundColor: color.play, borderColor: color.play }]}>
        <Label weight="bold" size={15} ink={chosen ? color.onSolid : color.muted} center>{number}</Label>
      </View>
      <Verse size={23} center style={{ flex: 1 }}>{text}</Verse>
      {!ordered && <Check size={20} color={chosen ? color.play : 'transparent'} />}
    </Pressable>
  );
}

// Use the spoken position, so repeated words and standalone pause marks do
// not shift the highlight. All three slices come from the untouched ayah.
function InContext({ verse, number }: { verse: Ayah; number?: number }) {
  if (number !== undefined) {
    let offset = 0;
    for (const token of spokenWords(verse)) {
      const end = offset + token.text.length;
      if (token.number === number) return (
        <>{verse.text.slice(0, offset)}<Text testID="learn-answer-in-ayah" style={styles.answerWord}>
          {verse.text.slice(offset, end)}
        </Text>{verse.text.slice(end)}</>
      );
      offset = end + 1;
    }
  }
  return <>{verse.text}</>;
}

function Explanation({ question, selection, recital }: { question: Question; selection: number[]; recital: Recital }) {
  const { lang, t, n, row } = useUI();
  const correct = checkAnswer(question, selection);
  const target = getAyahByKey(question.targetKey)!;
  // Game answers reference a single ayah or a consecutive run in the same surah.
  const verses = question.answer.map((_, i) => getAyah(target.surah, target.ayah + i)!);
  const word = question.mode === 'missing' ? question.options[question.answer[0]] : undefined;
  const heading = question.mode === 'order' ? t('الترتيب الصحيح', 'Correct order')
    : question.mode === 'next' ? t('الآية التالية', 'The next ayah') : t('الآية كاملة', 'The complete ayah');
  return (
    <View style={{ gap: 10 }}>
      {word && !correct ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: row, flexWrap: 'wrap', gap: 8 }}>
          <View style={[styles.comparison, { backgroundColor: color.rose }]}>
            <Label center size={14} weight="bold" ink={color.red}>{t('اختيارك', 'You chose')}</Label>
            <View testID="learn-chosen-word"><Verse size={25} center>{question.options[selection[0]]}</Verse></View>
          </View>
          <View style={[styles.comparison, { backgroundColor: color.mint }]}>
            <Label center size={14} weight="bold" ink={color.forest}>{t('الكلمة الصحيحة هي', 'The correct word is')}</Label>
            <View testID="learn-correct-word"><Verse size={25} center>{word}</Verse></View>
          </View>
        </View>
      ) : (
        <View accessibilityLiveRegion="polite" style={[styles.feedback, { backgroundColor: correct ? color.mint : color.rose }]}>
          <Row gap={6} style={{ justifyContent: 'center' }}>
            {correct ? <CircleCheck color={color.action} size={22} /> : <CircleAlert color={color.red} size={22} />}
            <Label center size={16} weight="bold" ink={correct ? color.forest : color.red}>
              {correct ? t('أحسنت، إجابة صحيحة', 'That’s right!')
                : question.mode === 'order' ? t('راجع الترتيب الصحيح', 'Check the correct order')
                : t('الإجابة الصحيحة هي', 'The correct answer is')}
            </Label>
          </Row>
          {word && <View testID="learn-correct-word"><Verse size={29} center>{word}</Verse></View>}
          {!correct && <Label weight="medium" center>
            {ayahName(verses[0], lang)}
            {verses.length > 1 && t(' إلى الآية ', ' to ayah ') + n(verses[verses.length - 1].ayah)}
          </Label>}
        </View>
      )}
      {(correct || word) && <SmallTitle>{heading}</SmallTitle>}
      {verses.map(v => (
        <View key={v.key} style={styles.solution}>
          {(correct || word || verses.length > 1) && <Label size={13} ink={color.muted}>{ayahName(v, lang)}</Label>}
          <Verse size={24} center><InContext verse={v} number={question.wordNumber} /></Verse>
        </View>
      ))}
      <ReciteButton compact recital={recital} label={t('استمع للإجابة', 'Listen to the answer')}
        onPlay={() => recital.start(verses)} />
    </View>
  );
}

function Summary({ correct, total, mistakes }: { correct: number; total: number; mistakes: Question[] }) {
  const { n, t, lang } = useUI();
  return (
    <View style={{ gap: 12 }}>
      <View style={[styles.score, { backgroundColor: color.cream }]}>
        {mistakes.length ? <Star fill={color.gold} color={color.honey} size={36} strokeWidth={1.4} /> : <GameReward />}
        <Label size={29} ink={color.ink} weight="bold" live center>{n(correct) + t(' من ', ' of ') + n(total)}</Label>
        <Label center ink={color.ink} weight="medium">
          {mistakes.length === 0 ? t('أحسنت! كل إجاباتك صحيحة.', 'All correct! Well done.')
            : t('يمكنك إعادة الأسئلة التي أخطأت فيها فقط.', 'You can try just the questions you missed.')}
        </Label>
      </View>
      {mistakes.length > 0 && (
        <>
          <SmallTitle>{t('راجع هذه المواضع', 'Practise these ayahs')}</SmallTitle>
          <Row wrap>
            {mistakes.map(q => (
              <Label key={q.id} size={14} ink={color.muted}>
                {ayahName(getAyahByKey(q.targetKey)!, lang)}
                {q.wordNumber && t(' · الكلمة ', ' · Word ') + n(q.wordNumber)}
              </Label>
            ))}
          </Row>
        </>
      )}
    </View>
  );
}

export function RecallSheet({ round, reciterId, edit, onProgress, onClose }: PracticeProps & { round: RecallRound }) {
  const { lang, t, n } = useUI();
  const current = getAyahByKey(round.pending[0]);
  const total = round.mastered.length + round.pending.length;
  const recital = useRecital(reciterId);
  const scroll = useRef<ScrollView>(null);
  const skipDouble = useRef(false);
  const errors = Object.keys(round.mistakes);
  function reveal() {
    skipDouble.current = false;
    edit(v => ({ ...v, practice: { ...round, shown: true } }));
  }

  function rate(rating: 'again' | 'good') {
    if (!current || skipDouble.current) return;
    skipDouble.current = true;
    recital.stop();
    const next = recall(round, rating);
    edit(v => ({ ...rateAyah(v, current.key, rating), practice: next }));
    if (!next.pending.length) {
      onProgress?.({ type: 'review', label: t('مراجعة من الذاكرة · عدد الآيات ', 'Memory review · Ayahs ') + n(total) });
    }
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function close() {
    if (!current) edit(v => ({ ...v, practice: undefined }));
    onClose();
  }

  const footer = !current
    ? <Action label={t('إنهاء المراجعة', 'Finish review')} icon={Check} tone="primary" onPress={close} />
    : round.shown ? (
      <Row>
        <Action label={t('أعدها لي', 'Try again')} icon={RotateCcw} onPress={() => rate('again')} fill compact />
        <Action label={t('أتقنتها', 'I know it')} icon={CheckCheck} onPress={() => rate('good')} tone="primary" fill compact />
      </Row>
    ) : <Action label={t('اكشف الآية', 'Reveal ayah')} icon={Eye} onPress={reveal} tone="primary" />;

  return (
    <Sheet title={t('مراجعة من الذاكرة', 'Memory practice')} footer={footer} onClose={close} scrollRef={scroll}
      subheading={t('أتقنت ', 'Mastered ') + n(round.mastered.length) + t(' من ', ' of ') + n(total)}>
      {current ? (
        <>
          <Label size={18} weight="bold" ink={color.forest} center live>{ayahName(current, lang)}</Label>
          {round.shown ? (
            <>
              <Card style={styles.prompt}>
                {current.bismillah && <Verse size={21} center ink={color.forest}>{current.bismillah}</Verse>}
                <Verse size={27} center>{current.text}</Verse>
              </Card>
              <ReciteButton recital={recital} label={t('استمع للآية', 'Listen to this ayah')} onPlay={() => recital.start([current])} />
              <Label ink={color.muted} center>{t('كيف كانت قراءتك؟', 'How did you do?')}</Label>
            </>
          ) : (
            <View style={styles.recall}>
              <Eye color={color.action} size={30} />
              <Label size={17} weight="medium" ink={color.forest} center>{t(
                'سمّع الآية من ذاكرتك ثم اكشفها لتراجع قراءتك.',
                'Recite from memory, then reveal the ayah and check.',
              )}</Label>
            </View>
          )}
          {!!round.mistakes[current.key] && !round.shown && (
            <AlertNote warning>{t('هذه فرصة أخرى لتثبيت الآية.', 'Another chance to learn this ayah.')}</AlertNote>
          )}
        </>
      ) : (
        <View style={styles.score}>
          <CheckCheck size={34} color={color.action} />
          <Label size={21} ink={color.forest} weight="bold" center live>{t('أتممت المراجعة', 'Review complete')}</Label>
          <Line />
          <Label center>{t('عدد المحاولات ', 'Attempts ') + n(round.attempts)}</Label>
          <Label center>{t('آيات راجعتها أكثر من مرة ', 'Ayahs practised again ') + n(errors.length)}</Label>
        </View>
      )}
    </Sheet>
  );
}

const styles = themed(() => StyleSheet.create({
  prompt: { backgroundColor: color.paper, borderColor: pick('#E3D9BE','#4A4230'), padding: 14, gap: 9 },
  gap: { backgroundColor: color.lilac, color: color.playInk, textDecorationLine: 'underline' },
  answerWord: { backgroundColor: pick('#E9DFFF','#3B2C60'), color: color.playInk },
  answer: {
    borderWidth: 1.5, borderColor: color.playLine, borderRadius: 15, paddingVertical: 6, paddingHorizontal: 12,
    alignItems: 'center', gap: 10, minHeight: 54, backgroundColor: color.white,
  },
  chosen: { borderColor: color.play, backgroundColor: color.lilac },
  number: {
    width: 30, height: 30, borderWidth: 1, borderColor: pick('#A89BC6','#7C6BA6'),
    borderRadius: 16, justifyContent: 'center', alignItems: 'center',
  },
  feedback: { padding: 12, borderRadius: 14, gap: 4 },
  comparison: { minWidth: '47%', maxWidth: '100%', flexGrow: 1, flexShrink: 1, padding: 8, borderRadius: 14 },
  solution: { backgroundColor: color.paper, borderColor: pick('#E3D9BE','#4A4230'), borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14, gap: 4 },
  score: { alignItems: 'center', padding: 20, backgroundColor: color.mint, borderRadius: 16, gap: 8 },
  recall: { gap: 12, padding: 30, borderRadius: 16, backgroundColor: color.faint, alignItems: 'center' },
}));
