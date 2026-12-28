import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  ArrowLeft, ArrowRight, CheckCheck, ChevronLeft, ChevronRight, Eye, EyeOff,
  Headphones, Link2, MicOff, RotateCcw, Settings2, Undo2,
} from 'lucide-react-native';
import { reciters } from '../../packages/quran';
import { accents } from '../ui/palette';
import { Action, Card, Choice, color, Label, Line, Row, Sheet, SmallTitle, useUI, Verse } from './ui';
import { useRecital } from './useRecital';
import { ReciteButton } from './Recite';
import { ayahName, loadPassage, surahName } from './study';
import { LanternScene } from './LanternScene';
import { PracticeLandscape } from './PracticeLandscape';
import { lampPath, linkQueue, updateLamp, lastRepeat } from './lanterns';
import type { Edit } from './useDocument';
import type { LearningProgress, Notebook } from './types';

type Props = {
  book: Notebook;
  edit: Edit<Notebook>;
  onProgress?: (event: LearningProgress) => void;
  pickerOpen: boolean;
  wide: boolean;
  onRead: () => void;
  onScrollTop?: () => void;
};

export function LinkPractice({ book, edit, onProgress, pickerOpen, wide, onRead, onScrollTop }: Props) {
  const { lang, ar, row, n, t } = useUI();
  const { lanterns, position, audio } = book;
  const { target, scene = 'lanterns', auto = true } = lanterns;
  const scenes = {
    lanterns: {
      name: t('فوانيس المسجد', 'Lanterns'), title: t('طريق المسجد', 'The path to the mosque'),
      reward: t('لإضاءة فانوس', 'to light a lantern'), automatic: t('يضيء فانوس', 'A lantern lights up'),
      complete: t('وصلت إلى المسجد!', 'You made it!'),
    },
    flowers: {
      name: t('الزهور', 'Flowers'), title: t('واحة الزهور', 'Flower meadow'),
      reward: t('لتتفتّح زهرة', 'to open a flower'), automatic: t('تتفتّح زهرة', 'A flower opens'),
      complete: t('أحسنت! تفتّحت الأزهار كلها.', 'Your whole meadow is in bloom!'),
    },
    palms: {
      name: t('النخيل', 'Palms'), title: t('بستان النخيل', 'Palm grove'),
      reward: t('لتُثمر نخلة', 'to grow dates'), automatic: t('تُثمر نخلة', 'A palm grows dates'),
      complete: t('أحسنت! أثمرت كل النخلات.', 'Every palm is bearing fruit!'),
    },
    stars: {
      name: t('النجوم', 'Stars'), title: t('نجوم السماء', 'Night sky'),
      reward: t('لإضاءة نجمة', 'to light a star'), automatic: t('تضيء نجمة', 'A star lights up'),
      complete: t('أحسنت! أضأت النجوم كلها.', 'You lit up the night sky!'),
    },
  };
  const path = scenes[scene];
  const verses = useMemo(() => loadPassage(position.passage), [position.passage]);
  const { pos, items, pair, canLink, done, count, id } = lampPath(verses, position.key, lanterns);
  const first = items[0];
  const current = useRef({ id, count });
  current.current = { id, count };
  const recital = useRecital(audio.reciterId);
  const reciter = reciters.find(r => r.id === audio.reciterId)!;
  const [settings, setSettings] = useState(false);
  const [covered, setCovered] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const testing = lastRepeat(lanterns, count);
  const hidden = covered || (testing && !revealed);
  const [startOver, setStartOver] = useState(false);
  const { phase } = recital.state;
  const running = phase !== 'idle' && phase !== 'error';
  const sideBySide = phase === 'idle' || (wide && running);
  const listenWidth = wide ? 1.2 : ar ? 1 : 1.65;
  const finalVerse = pos + 1 === verses.length;
  const Next = ar ? ArrowLeft : ArrowRight;
  const title = pair
    ? surahName(first.surah, lang) + t(' · الآيتان ', ' · Ayahs ') + n(first.ayah) + t(' و', ' & ') + n(items[1].ayah)
    : ayahName(first, lang);
  const progress = (pair ? t('تكرار الآيتين', 'Both ayahs') : t('تكرار الآية', 'One ayah'))
    + ' · ' + n(count) + t(' من ', ' of ') + n(target);
  const manual = t('ردّدت بنفسي', 'I recited it');
  const recite = pair ? t('ردّد الآيتين', 'Recite both') : t('ردّد الآية', 'Recite the ayah');
  const instruction = done ? path.complete
    : phase === 'paused' ? t('اضغط «استئناف» لإكمال التكرار.', 'Tap “Resume” to finish this repeat.')
    : running ? t('ردّد مع القارئ. ', 'Recite along. ') + path.automatic
      + (pair ? t(' بعد الآيتين.', ' after both ayahs.') : t(' بعد الآية.', ' after the ayah.'))
    : recite + t(' واضغط «' + manual + '» ', '. Tap “' + manual + '” ') + path.reward + '.';
  const landscape = scene === 'lanterns' ? (
    <LanternScene count={count} target={target} compact={!wide} progress={progress} />
  ) : (
    <View style={{ gap: 4 }}>
      <Label testID="learn-link-progress" live center weight="bold" ink={color.forest}>{progress}</Label>
      <PracticeLandscape scene={scene} count={count} target={target} compact={!wide} />
    </View>
  );

  useEffect(() => { if (pickerOpen) recital.stop(); }, [pickerOpen, recital.stop]);
  useEffect(() => {
    setCovered(false);
    setStartOver(false);
  }, [id]);
  useEffect(() => { setRevealed(false); }, [id, count, target, lanterns.testLast]);

  function record() {
    if (current.current.id !== id || current.current.count >= target) return;
    const next = ++current.current.count;
    edit(v => updateLamp(v, id, next));
    if (next === target) {
      onProgress?.({ type: 'review', label: t('ربط الآيات', 'Ayah practice') + ' · ' + title + ' × ' + n(target) });
    }
  }

  function selectScene(value: keyof typeof scenes) {
    edit(v => ({ ...v, lanterns: { ...v.lanterns, scene: value } }));
  }

  function setAuto(value: boolean) {
    edit(b => ({ ...b, lanterns: { ...b.lanterns, auto: value } }));
  }

  function play() {
    const remaining = auto ? target - count : 1;
    const last = items[items.length - 1];
    recital.start(linkQueue(items, remaining), 1, key => {
      // Interrupted clips and a partial pair earn no lantern.
      if (key === last.key) record();
    });
  }

  function jump(index: number) {
    const next = verses[index];
    if (!next) return;
    recital.stop();
    edit(v => ({ ...v, position: { ...v.position, key: next.key } }));
    onScrollTop?.();
  }

  function options() {
    recital.stop();
    setSettings(true);
  }

  function setPair(value: boolean) {
    if (value === pair) return;
    recital.stop();
    edit(v => ({ ...v, lanterns: { ...v.lanterns, pair: value } }));
  }

  return (
    <View style={{ flexDirection: wide ? row : 'column', gap: 14, alignItems: wide ? 'flex-start' : 'stretch' }}>
      <Card style={{ flex: wide ? 1 : undefined, padding: wide ? 16 : 10, paddingTop: wide ? 16 : 8, gap: wide ? 10 : 4 }}>
        {canLink ? (
          <View testID="learn-link-modes" accessibilityRole="radiogroup"
            accessibilityLabel={t('طريقة التدريب', 'Practice settings')} style={{ flexDirection: row, gap: 6 }}>
            <Choice link title={t('آية واحدة', 'One ayah')}
              selected={!pair} onPress={() => setPair(false)} />
            <Choice link title={t('اربطها بالتالية', wide ? 'Link to the next ayah' : 'Link ayahs')}
              accessibilityLabel={t('اربطها بالتالية', 'Link to the next ayah')}
              selected={pair} onPress={() => setPair(true)} />
          </View>
        ) : (
          <View testID="learn-link-single-only" style={{ backgroundColor: accents.verses.soft, borderRadius: 13, padding: 9 }}>
            <Label weight="bold" ink={accents.verses.ink}>{t('آية واحدة', 'One ayah')}</Label>
            <Label size={14}>{verses.length === 1
              ? t('في وردك آية واحدة. اختر وردًا أطول لربط آيتين.', 'Your passage has one ayah. Choose a longer passage to link two.')
              : finalVerse
                ? t('هذه آخر آية في الورد. ردّدها وحدها.', 'This is the last ayah in your passage. Recite it on its own.')
                : t('تبدأ بعدها سورة جديدة. ردّد هذه الآية وحدها.', 'A new surah comes next. Recite this ayah on its own.')}</Label>
          </View>
        )}
        {!wide && <View style={{ width: '100%', maxWidth: 380, alignSelf: 'center' }}>{landscape}</View>}
        <Row style={{ justifyContent: 'space-between' }}>
          <Label testID="learn-link-reference" weight="bold" title live ink={accents.verses.ink}>{title}</Label>
          <Action label={hidden ? t('أظهر النص', 'Show text') : t('أخفِ النص', 'Hide text')}
            icon={hidden ? Eye : EyeOff} tone="quiet" compact style={{ flexShrink: 0, paddingHorizontal: 5 }}
            onPress={() => { setCovered(!hidden); setRevealed(testing && hidden); }} />
        </Row>
        {hidden ? (
          <View style={{ minHeight: 88, backgroundColor: color.faint, borderRadius: 14, justifyContent: 'center' }}>
            <Label ink={color.muted} center>{testing ? t('التكرار الأخير · سمّع من ذاكرتك', 'Last repeat · Recite from memory') :
                t('ردّد من الذاكرة', 'Recite from memory')}</Label>
          </View>
        ) : (
          <View style={{ gap: wide ? 6 : 0 }}>
            {items.map((a, index) => (
              <View key={a.key}>
                {index > 0 && (
                  <Row>
                    <View style={{ flex: 1 }}><Line /></View>
                    <Link2 size={17} color={accents.verses.solid} />
                    <View style={{ flex: 1 }}><Line /></View>
                  </Row>
                )}
                {a.bismillah && <Verse size={21} ink={color.forest} center>{a.bismillah}</Verse>}
                <Verse size={wide ? 28 : 24} center
                  style={{ backgroundColor: recital.state.key === a.key ? color.mint : color.paper, borderRadius: 12, paddingHorizontal: wide ? 8 : 3 }}>
                  {a.text}
                </Verse>
              </View>
            ))}
          </View>
        )}
        <Label testID="learn-link-instruction" ink={color.forest} size={done ? 16 : 14}
          weight={done ? 'bold' : 'medium'} center live>{instruction}</Label>
        {done ? (
          <>
            <Action label={finalVerse ? t('العودة للمصحف', 'Back to reader') : t('انتقل للآية التالية', 'Continue to next ayah')}
              icon={Next} tone="primary" onPress={() => finalVerse ? onRead() : jump(pos + 1)} />
            <Action label={t('جولة جديدة', 'New round')} icon={RotateCcw}
              onPress={() => { recital.stop(); edit(v => updateLamp(v, id, 0)); }} tone="soft" />
          </>
        ) : (
          <View style={{ flexDirection: sideBySide ? row : 'column', gap: 6 }}>
            <View style={{ minWidth: 0, flex: sideBySide ? listenWidth : undefined }}>
              <ReciteButton recital={recital} onPlay={play} tone={running ? 'audio' : 'listenOutline'} compact={!wide} stretch
                label={auto ? t('استمع وردّد', 'Listen and repeat') : t('استمع مرة واحدة', 'Listen once')} />
            </View>
            <Action label={manual} icon={CheckCheck} fill={sideBySide} compact tone={running ? 'plain' : 'link'}
              style={{ paddingHorizontal: wide ? 10 : 3 }}
              disabled={running} onPress={() => { recital.stop(); record(); }} />
          </View>
        )}
        <Row gap={6}>
          <Action label={t('السابقة', 'Previous')} fill compact disabled={pos === 0}
            style={{ paddingHorizontal: 4 }}
            icon={ar ? ChevronRight : ChevronLeft} onPress={() => jump(pos - 1)} tone="soft" />
          {!done && <Action label={t('تراجع', 'Undo')} icon={Undo2} compact disabled={running || !count}
            style={{ paddingHorizontal: 6 }}
            onPress={() => { recital.stop(); edit(v => updateLamp(v, id, count - 1)); }} />}
          <Action label={t('التالية', 'Next')} fill compact disabled={finalVerse || done}
            style={{ paddingHorizontal: 4 }}
            icon={ar ? ChevronLeft : ChevronRight} onPress={() => jump(pos + 1)} tone="soft" />
        </Row>
      </Card>
      <Card style={{ width: wide ? 300 : undefined, padding: wide ? 16 : 12, gap: wide ? 10 : 6 }}>
        <SmallTitle>{path.title}</SmallTitle>
        {wide && <>
          {landscape}
          <Line />
        </>}
        <Row>
          <Headphones size={18} color={color.action} />
          <Label weight="medium">{ar ? reciter.nameAr : reciter.nameEn}</Label>
        </Row>
        <Action icon={Settings2} compact onPress={options} label={t('القارئ والتكرار', 'Reciter & repeats')} />
        <Row>
          <MicOff size={17} color={color.muted} />
          <Label size={13} ink={color.muted}>{t('لا نسجّل صوتك.', 'Your voice is not recorded.')}</Label>
        </Row>
        {count > 0 && !done && (
          <Action label={t('بدء التكرار من جديد', 'Restart repetitions')} icon={RotateCcw} tone="quiet"
            onPress={() => { recital.stop(); setStartOver(true); }} compact />
        )}
      </Card>
      {settings && (
        <Sheet title={t('القارئ والتكرار', 'Reciter & repeats')} onClose={() => setSettings(false)}
          footer={<Action label={t('العودة للتدريب', 'Back to practice')} tone="primary" onPress={() => setSettings(false)} />}>
          <SmallTitle>{t('مرات التكرار', 'Repeat count')}</SmallTitle>
          <Row>
            {([1, 3, 5, 7] as const).map(v => (
              <Action key={v} compact fill checked={target === v} label={n(v)} tone={target === v ? 'selected' : 'plain'}
                onPress={() => edit(b => ({ ...b, lanterns: { ...b.lanterns, target: v } }))} />
            ))}
          </Row>
          <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={t('طريقة التكرار', 'Playback mode')}>
            <Choice title={scene === 'lanterns' ? t('تكرار تلقائي حتى المسجد', 'Repeat until the mosque') :
              t('كرّر تلقائيًا حتى النهاية', 'Repeat automatically')}
              selected={auto} onPress={() => setAuto(true)} />
            <Choice title={t('تشغيل مرة كل ضغطة', 'Play once per tap')}
              selected={!auto} onPress={() => setAuto(false)} />
          </View>
          <Action checked={!!lanterns.testLast} tone={lanterns.testLast ? 'selected' : 'plain'} icon={EyeOff}
            label={t('أخفِ النص في التكرار الأخير', 'Hide text on the last repeat')}
            onPress={() => edit(v => ({ ...v, lanterns: { ...v.lanterns, testLast: !v.lanterns.testLast } }))} />
          <SmallTitle>{t('اختر المشهد', 'Choose a scene')}</SmallTitle>
          <Row wrap gap={6}>
            {(['lanterns', 'flowers', 'palms', 'stars'] as const).map(v =>
              <Action key={v} compact checked={v === scene} label={scenes[v].name} tone={v === scene ? 'selected' : 'plain'}
                onPress={() => selectScene(v)} />)}
          </Row>
          <SmallTitle>{t('القارئ', 'Reciter')}</SmallTitle>
          <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={t('القارئ', 'Reciter')}>
            {reciters.map(r => (
              <Choice key={r.id} title={ar ? r.nameAr : r.nameEn} selected={audio.reciterId === r.id}
                onPress={() => edit(b => ({ ...b, audio: { ...b.audio, reciterId: r.id } }))} />
            ))}
          </View>
        </Sheet>
      )}
      {startOver && (
        <Sheet title={t('بدء التكرار من جديد؟', 'Restart repetitions?')} onClose={() => setStartOver(false)}>
          <Label>{t('سيبدأ العد من الصفر لهذا التدريب فقط.', 'This resets the count for this practice only.')}</Label>
          <Action label={t('ابدأ من الصفر', 'Start over')} tone="destructive"
            onPress={() => { edit(v => updateLamp(v, id, 0)); setStartOver(false); }} />
          <Action label={t('احتفظ بتقدّمي', 'Keep my progress')} onPress={() => setStartOver(false)} />
        </Sheet>
      )}
    </View>
  );
}
