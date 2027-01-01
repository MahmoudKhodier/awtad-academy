import React, { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, CheckCheck, CircleAlert, Hand, RotateCcw } from 'lucide-react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { getAyahByKey, type Ayah } from '../../packages/quran';
import { Action, Card, color, Label, Row, Sheet, SmallTitle, useUI, Verse, webPressed } from './ui';
import { ayahName } from './study';
import { flip, matchFragments, matchScore, replayMatch, retryMatch, type MemoryRound } from './matching';
import { gameTitle } from './Games';
import { GameArt, GameReward } from './GameArt';
import type { LearningProgress, MatchRound, MatchSide, Notebook } from './types';
import type { Edit } from './useDocument';
import { themed, pick } from '../ui/palette';

export function MatchSheet({ round, edit, onProgress, onClose }: {
  round: MemoryRound;
  edit: Edit<Notebook>;
  onProgress?: (event: LearningProgress) => void;
  onClose: () => void;
}) {
  const { lang, t, n, ar } = useUI();
  const scroll = useRef<ScrollView>(null);
  const finished = round.matched.length === round.openings.length;
  const reported = useRef(false);
  const score = matchScore(round);
  const title = gameTitle('match', lang);
  const verses = round.openings.map(key => getAyahByKey(key)!).sort((a, b) => a.id - b.id);
  const first = verses[0];
  const last = verses[verses.length - 1];

  function update(practice: MemoryRound | undefined) {
    edit(v => ({ ...v, practice }));
  }

  // A paired or incorrect card becomes disabled. Give keyboard users a
  // predictable place to read the correction and reach the next enabled action.
  function focusBoard(atTop = true) {
    if (atTop) scroll.current?.scrollTo({ y: 0, animated: false });
    if (Platform.OS === 'web') scroll.current?.getScrollableNode()?.focus({ preventScroll: true });
  }

  function choose(side: MatchSide, key: string) {
    if (finished || reported.current) return;
    const next = flip(round, side, key);
    if (round === next) return;
    if (next.matched.length < next.openings.length) {
      update(next);
      if (next.miss || next.alternative) focusBoard();
      else if (next.matched.length > round.matched.length) focusBoard(false);
      return;
    }
    reported.current = true;
    const { correct, total, percent } = matchScore(next);
    edit(v => ({
      ...v, practice: next,
      latest: { exercise: 'match', first: first.key, last: last.key, correct, total },
    }));
    onProgress?.({ type: 'quiz', label: title + ' · ' + t('عدد الأزواج ', 'Pairs ') + n(correct), score: percent });
    focusBoard();
  }

  function restart(which: 'all' | 'missed') {
    const replay = replayMatch(round, which);
    if (!replay) return;
    reported.current = false;
    update(replay);
    focusBoard();
  }

  function close() {
    if (finished) update(undefined);
    onClose();
  }

  const retry = retryMatch(round);
  const kept = retry.flipped;
  const correction = (round.miss || round.alternative) && kept && getAyahByKey(kept.key);
  const missed = round.missed ?? [];
  const canRetry = missed.length >= 2 && missed.length < verses.length;
  const lastMatch = round.matched.length ? getAyahByKey(round.matched[round.matched.length - 1]) : undefined;
  const footer = finished ? (
    <View style={{ gap: 7 }}>
      {canRetry && <Action tone="play" icon={RotateCcw} label={t('أعد الأزواج الصعبة', 'Retry missed pairs')}
        onPress={() => restart('missed')} />}
      <Row style={{ alignItems: 'stretch' }}>
        <Action fill compact tone="playSoft" icon={RotateCcw} label={t('العب مجددًا', 'Play again')}
          onPress={() => restart('all')} />
        <Action fill compact tone={canRetry ? 'playSoft' : 'play'} icon={Check}
          label={t('إنهاء اللعبة', 'Finish game')} onPress={close} />
      </Row>
    </View>
  ) : round.miss && kept ? (
    <View style={styles.feedback}>
      <Row gap={7}>
        <CircleAlert color={color.red} size={20} />
        <Label size={14} weight="medium" ink={color.red} live>
          {t('البطاقتان من آيتين مختلفتين. ', 'These are from different ayahs. ')}
          {kept.side === 'openings'
            ? t('صِل البداية ', 'Match opening ') + n(round.openings.indexOf(kept.key) + 1)
              + t(' بالنهاية ', ' to ending ') + endingSymbol(round.endings.indexOf(kept.key), ar) + '.'
            : t('صِل النهاية ', 'Match ending ') + endingSymbol(round.endings.indexOf(kept.key), ar)
              + t(' بالبداية ', ' to opening ') + n(round.openings.indexOf(kept.key) + 1) + '.'}
        </Label>
      </Row>
      <Action icon={RotateCcw} tone="play" label={t('جرّب مرة أخرى', 'Try again')}
        onPress={() => { update(retry); focusBoard(); }} />
    </View>
  ) : (
    <Row gap={8} style={{ justifyContent: 'center', minHeight: 78 }}>
      {round.matched.length && !round.flipped ? <CheckCheck size={21} color={color.action} /> : <Hand size={19} color={color.play} />}
      <Label weight="medium" size={15} center live ink={color.ink}>
        {round.alternative && kept
          ? t('هذه الكلمات متشابهة. ', 'These words are similar. ') + (kept.side === 'openings'
            ? t('جرّب النهاية ', 'Try ending ') + endingSymbol(round.endings.indexOf(kept.key), ar)
            : t('جرّب البداية ', 'Try opening ') + n(round.openings.indexOf(kept.key) + 1)) + '.'
          : round.flipped?.side === 'openings' ? t('الآن اختر نهاية الآية.', 'Now find its ending.')
          : round.flipped ? t('الآن اختر بداية الآية.', 'Now find its opening.')
            : lastMatch ? t('أحسنت! ', 'A match! ') + ayahName(lastMatch, lang)
              + t('. ابحث عن الزوج التالي.', '. Find another pair.')
              : t('اقلب بطاقة من كل عمود.', 'Flip one card in each column.')}
      </Label>
    </Row>
  );

  return (
    <Sheet title={title} gameArt={<GameArt game="match" />} onClose={close} footer={footer} width={560} scrollRef={scroll}
      subheading={finished ? t('نتيجة اللعبة', 'Your result')
        : t('الأزواج ', 'Pairs ') + n(score.correct) + t(' من ', ' / ') + n(verses.length)
          + t('  ·  المحاولات ', '  ·  Attempts ') + n(score.total)}>
      {finished ? (
        <>
          <Card style={styles.result}>
            <GameReward />
            <Label ink={color.ink} size={20} weight="bold" center live>
              {t('أحسنت! وجدت كل الأزواج.', 'You found every pair!')}
            </Label>
            <Label size={16} ink={color.ink} center weight="medium">
              {t('أزواج صحيحة ', 'Pairs ') + n(score.correct) + t('  ·  المحاولات ', '  ·  Attempts ') + n(score.total)}
            </Label>
          </Card>
          <SmallTitle>{t('الآيات كاملة', 'The complete ayahs')}</SmallTitle>
          {verses.map(a => (
            <Card key={a.key} style={styles.verse}>
              <Row wrap gap={4} style={{ justifyContent: 'space-between' }}>
                <Label ink={color.muted} size={14}>{ayahName(a, lang)}</Label>
                {missed.includes(a.key) && <Label ink={color.honey} size={14} weight="medium">
                  {t('للمراجعة', 'Practise again')}
                </Label>}
              </Row>
              <Verse size={23} center>{a.text}</Verse>
            </Card>
          ))}
        </>
      ) : (
        <>
          {correction && kept && (
            <Card style={styles.verse}>
              <Label ink={color.playInk} size={15} weight="bold" live>
                {(kept.side === 'openings'
                  ? t('البداية ', 'Opening ') + n(round.openings.indexOf(kept.key) + 1)
                  : t('النهاية ', 'Ending ') + endingSymbol(round.endings.indexOf(kept.key), ar))
                  + ' · ' + ayahName(correction, lang)}
              </Label>
              <MatchCorrection verse={correction} firstSide={kept.side} />
            </Card>
          )}
          <Row gap={9} style={{ alignItems: 'stretch' }}>
            {(['openings', 'endings'] as const).map(side => (
              <View key={side} style={styles.column}>
                <Label center weight="bold" ink={side === 'openings' ? color.playInk : color.honey}>
                  {side === 'openings' ? t('بداية الآية', 'Opening') : t('نهاية الآية', 'Ending')}
                </Label>
                {round[side].map((key, index) => (
                  <MemoryCard key={index} index={index} side={side} ayahKey={key} round={round}
                    onPress={() => choose(side, key)} />
                ))}
              </View>
            ))}
          </Row>
        </>
      )}
    </Sheet>
  );
}

function endingSymbol(index: number, ar: boolean) {
  return (ar ? 'أبجد' : 'ABCD')[index];
}

/** Highlight the other card in its original position, even if the same
 * words occur elsewhere. No text from the incorrectly chosen card is used. */
function MatchCorrection({ verse, firstSide }: { verse: Ayah; firstSide: MatchSide }) {
  const side = firstSide === 'openings' ? 'endings' : 'openings';
  const length = matchFragments(verse)![side].length;
  const start = side === 'openings' ? 0 : verse.text.length - length;
  const end = start + length;
  return (
    <View testID="learn-match-correction">
      <Verse size={23} center>
        {verse.text.slice(0, start)}<Text testID="learn-match-answer" style={styles.answer}>
          {verse.text.slice(start, end)}
        </Text>{verse.text.slice(end)}
      </Verse>
    </View>
  );
}

function MemoryCard({ index, side, ayahKey, round, onPress }: {
  index: number; side: MatchSide; ayahKey: string; round: MatchRound; onPress: () => void;
}) {
  const { n, t, ar } = useUI();
  const [focused, setFocused] = useState(false);
  const opening = side === 'openings';
  const selected = round.flipped?.side === side && round.flipped.key === ayahKey;
  const matched = round.matched.indexOf(ayahKey);
  const wrong = round.miss?.[side] === ayahKey;
  const visible = selected || matched >= 0 || wrong;
  const disabled = matched >= 0 || !!round.miss;
  const text = matchFragments(getAyahByKey(ayahKey)!)![side];
  const symbol = opening ? n(index + 1) : endingSymbol(index, ar);
  const caption = (opening ? t('بداية ', 'Opening ') : t('نهاية ', 'Ending ')) + symbol;
  const label = caption + (visible ? ' · ' + text : t(' · مقلوبة', ' · Face down'))
    + (wrong ? t(' · ليستا زوجًا', ' · Not a match') : '')
    + (matched >= 0 ? t(' · زوج ', ' · Pair ') + n(matched + 1) : '');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      testID={'learn-match-' + side + '-' + index}
      onPress={onPress} disabled={disabled} accessibilityState={{ selected, disabled }} {...webPressed(selected)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.tile, opening ? styles.first : styles.last,
        visible && styles.visible, matched >= 0 && styles.pair, wrong && styles.miss,
        focused && !disabled && { borderColor: color.focus }, pressed && { opacity: 0.8 },
      ]}>
      {visible ? (
        <>
          {matched >= 0 && <Row gap={3} style={styles.tag}>
            <Check size={13} strokeWidth={2.4} color={color.forest} />
            <Label ink={color.forest} size={12} weight="bold">{n(matched + 1)}</Label>
          </Row>}
          {(wrong || selected) && (
            <Label size={14} center ink={wrong ? color.red : opening ? color.playInk : color.honey} weight="bold">{symbol}</Label>
          )}
          <Verse size={20} center style={{ width: '100%' }}>{text}</Verse>
        </>
      ) : <CardBack number={symbol} opening={opening} />}
    </Pressable>
  );
}

/** Geometric eight-point rosette on each face-down card. */
function CardBack({ number, opening }: { number: string; opening: boolean }) {
  const ink = opening ? '#E1D1FF' : '#BC8A34';
  return (
    <View pointerEvents="none" style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={86} height={72} viewBox="0 0 86 72">
        <G fill="none" stroke={ink} strokeWidth={1}>
          <Path d="M2 36H16M70 36H84M43 3V9M43 63V69" strokeLinecap="round" />
          <Rect x={23} y={16} width={40} height={40} rx={3} transform="rotate(45 43 36)" />
          <Rect x={23} y={16} width={40} height={40} rx={3} />
          <Circle cx={43} cy={36} r={16.7} />
        </G>
      </Svg>
      <Label size={18} weight="bold" center ink={opening ? color.onSolid : color.honey}
        style={{ position: 'absolute' }}>{number}</Label>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  feedback: { gap: 8, minHeight: 78, justifyContent: 'center' },
  result: { backgroundColor: color.cream, borderColor: pick('#F7D68F','#6E5726'), padding: 17, gap: 4, alignItems: 'center' },
  verse: { backgroundColor: color.paper, padding: 12, gap: 3 },
  answer: { backgroundColor: color.mint, color: color.forest },
  column: { flex: 1, gap: 9, minWidth: 0 },
  tile: {
    minHeight: 112, borderWidth: 1.5, borderRadius: 15, paddingVertical: 5, paddingHorizontal: 6,
    alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  first: { backgroundColor: color.play, borderColor: color.playInk },
  last: { backgroundColor: pick('#FFF0CA','#3F3115'), borderColor: pick('#D8AB5D','#A88343') },
  visible: { backgroundColor: color.paper, borderColor: color.play },
  pair: { backgroundColor: color.mint, borderColor: pick('#B6D8C9','#3C6657') },
  tag: { paddingHorizontal: 6, backgroundColor: pick('#CAE9DA','#1F4B40'), borderRadius: 10 },
  miss: { backgroundColor: color.rose, borderColor: color.red },
}));
