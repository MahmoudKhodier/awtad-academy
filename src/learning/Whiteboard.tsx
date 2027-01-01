import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  Bookmark, ChevronLeft, ChevronRight, Eye, EyeOff, Highlighter, RotateCcw,
} from 'lucide-react-native';
import { getAyahByKey, spokenWords, type Ayah } from '../../packages/quran';
import { adjacentAyah, ayahName, withKey } from './study';
import { Action, Card, color, Field, Label, Row, SaveNotice, Sheet, SmallTitle, useUI, Verse } from './ui';
import { ReciteButton } from './Recite';
import { useRecital } from './useRecital';
import { type Edit, useDocument } from './useDocument';
import { boardKey } from './BoardReferences';
import { type Artwork, type Board, hasContent, hasDrawing, restoreBoard, toggleBrush } from './ink';
import { BoardCanvas, type PaperView } from './BoardCanvas';
import { BoardButton, initialBrushes, type Brushes } from './BoardTools';
import type { Notebook, Passage, ReadingPosition } from './types';
import { themed, pick } from '../ui/palette';

type Props = {
  book: Notebook;
  edit: Edit<Notebook>;
  studentId: string;
  wide: boolean;
  pickerOpen: boolean;
  onSaved: () => void;
  onShareDraft?: (imageDataUri: string) => void;
};

export function Whiteboard({ book, edit, studentId, wide, onSaved, pickerOpen, onShareDraft }: Props) {
  const { ar, lang, n, t } = useUI();
  const { width, fontScale } = useWindowDimensions();
  const ayah = getAyahByKey(book.position.key)!;
  const before = adjacentAyah(book.position, -1);
  const after = adjacentAyah(book.position, 1);
  const recital = useRecital(book.audio.reciterId);
  const [settings, setBrushes] = useState(initialBrushes);
  const textSpace = width / Math.max(1, fontScale);
  const compact = !wide && textSpace < 500;
  const stackSaved = compact && textSpace < 310;
  const arrows = textSpace >= (ar ? 360 : 400);
  const saved = t('سبوراتي', 'Saved boards') + ' · ' + n(book.boards.length);

  useEffect(() => {
    if (pickerOpen) recital.stop();
  }, [pickerOpen, recital.stop]);

  function move(next?: ReadingPosition) {
    if (!next) return;
    recital.stop();
    edit(b => ({ ...b, position: next }));
  }

  function register(nonempty: boolean) {
    edit(b => b.boards.includes(ayah.key) === nonempty ? b : {
      ...b, boards: withKey(b.boards, ayah.key, nonempty),
    });
  }

  const storageKey = boardKey(studentId, ayah);
  return (
    <View style={{ gap: wide ? 12 : 5 }}>
      <Row gap={compact ? 5 : 12} style={[styles.navigation, stackSaved && styles.stack]}>
        <Row gap={compact ? 4 : 12} style={{ flexGrow: compact && !stackSaved ? 1 : 0,
          flexBasis: compact && !stackSaved ? 0 : 'auto', flexShrink: 1 }}>
          <Action compact icon={arrows ? (ar ? ChevronRight : ChevronLeft) : undefined}
            label={compact ? t('السابقة', 'Previous') : t('الآية السابقة', 'Previous ayah')}
            accessibilityLabel={t('الآية السابقة', 'Previous ayah')} style={compact && styles.shortNav}
            onPress={() => move(before)} disabled={!before} />
          <Label title live center size={16} weight="bold" ink={color.forest} style={compact && { flex: 1 }}>
            {compact && book.position.passage.kind === 'range'
              ? t('الآية ', 'Ayah ') + n(ayah.ayah) : ayahName(ayah, lang)}
          </Label>
          <Action compact icon={arrows ? (ar ? ChevronLeft : ChevronRight) : undefined}
            label={compact ? t('التالية', 'Next') : t('الآية التالية', 'Next ayah')}
            accessibilityLabel={t('الآية التالية', 'Next ayah')} style={compact && styles.shortNav}
            onPress={() => move(after)} disabled={!after} />
        </Row>
        <Action compact icon={compact && !ar && !stackSaved ? undefined : Bookmark} onPress={onSaved}
          style={compact && [styles.shortNav, { paddingHorizontal: 7 }]} tone="soft" label={saved} />
      </Row>
      <Page key={storageKey} storageKey={storageKey} verse={ayah} wide={wide} onRegister={register}
        passage={book.position.passage} onShareDraft={onShareDraft} settings={settings} setBrushes={setBrushes}
        playback={<ReciteButton recital={recital} compact label={t('استمع للآية', 'Listen to ayah')}
          onPlay={() => recital.start([ayah])} />} />
    </View>
  );
}

function Page({ storageKey, verse, wide, onRegister, playback, passage, onShareDraft, settings, setBrushes }: {
  storageKey: string;
  verse: Ayah;
  wide: boolean;
  onRegister: (nonempty: boolean) => void;
  playback: React.ReactNode;
  passage: Passage;
  onShareDraft?: Props['onShareDraft'];
  settings: Brushes;
  setBrushes: (next: Brushes) => void;
}) {
  const { row, t, n, lang } = useUI();
  const { width, height } = useWindowDimensions();
  // A rejected edit in a stale tab must not add or remove a saved board.
  const document = useDocument<Board>(storageKey, raw => restoreBoard(raw, verse),
    Platform.OS === 'web' ? saved => onRegister(hasContent(saved)) : undefined);
  const { status, value, edit } = document;
  const { art, note } = value;
  const [back, setBack] = useState<Artwork[]>([]);
  const [ahead, setAhead] = useState<Artwork[]>([]);
  useEffect(() => {
    if (status === 'loading' && (back.length || ahead.length)) {
      setBack([]);
      setAhead([]);
    }
  }, [status, back.length, ahead.length]);
  const [large, setLarge] = useState(false);
  const [paperView, setPaperView] = useState<PaperView>();
  // Start fresh ruled paper at the writing edge. Reopened work always fits in full.
  const phone = width < 540 && width < height && height >= 480;
  const view = paperView ?? (phone && art.paper === 'lined' && !hasDrawing(art)
    ? (lang === 'ar' ? 'right' : 'left') : 'whole');
  const [showSource, setShowSource] = useState<boolean>();
  const [brush, setBrush] = useState<'highlight' | 'covered'>('highlight');
  const tokens = spokenWords(verse);
  const covered = new Set(art.covered);
  const highlights = new Set(art.highlight);
  const shown = status !== 'read-error' && status !== 'loading';
  const wordTitle = art.ayah && art.ayah !== verse.key
    ? t('كلمات التدريب · ', 'Practice words · ') + ayahName(verse, lang)
    : t('كلمات الآية', 'Ayah words');
  const showWords = t('إظهار كلمات التدريب', 'Show practice words');
  const hideWords = t('إخفاء كلمات التدريب', 'Hide practice words');

  function change(next: Artwork, nextNote = note) {
    // Keep a stroke at the same scale after lifting the pen. Insertions can span both sides.
    if (next.ayah !== art.ayah || next.labels.length > art.labels.length) setPaperView('whole');
    else if (!paperView && hasDrawing(next)) setPaperView(view);
    // Keep a covered word out of sight, including when reopening a saved exercise.
    if (showSource && next.covered.length > art.covered.length) setShowSource(undefined);
    const newDocument = { ...value, art: next, note: nextNote };
    edit(() => newDocument);
    if (Platform.OS !== 'web' && status !== 'temporary') onRegister(hasContent(newDocument));
  }

  function draw(next: Artwork) {
    setBack([...back.slice(-29), art]);
    setAhead([]);
    change(next);
  }

  function undo() {
    if (!back.length) return;
    setAhead([art, ...ahead]);
    change(back[back.length - 1]);
    setBack(back.slice(0, -1));
  }

  function redo() {
    if (!ahead.length) return;
    setBack([...back, art]);
    change(ahead[0]);
    setAhead(ahead.slice(1));
  }

  const canvas = {
    art, verse, passage, settings, set: setBrushes, draw, onShareDraft,
    paperView: phone ? view : undefined, setPaperView,
    showSource: showSource ?? !covered.size, setShowSource,
    undo: back.length ? undo : undefined, redo: ahead.length ? redo : undefined,
  };

  const words = (
    <View style={{ gap: 10 }}>
      <Row wrap gap={6}>
        <Action label={t('تلوين', 'Highlight')} icon={Highlighter} compact style={styles.wordTool}
          tone={brush === 'highlight' ? 'boardSoft' : 'plain'} checked={brush === 'highlight'}
          onPress={() => setBrush('highlight')} />
        <Action label={t('إخفاء كلمة', 'Hide a word')} icon={EyeOff} compact style={styles.wordTool}
          tone={brush === 'covered' ? 'boardSoft' : 'plain'} checked={brush === 'covered'}
          onPress={() => setBrush('covered')} />
        <Action label={covered.size ? showWords : hideWords}
          icon={covered.size ? Eye : EyeOff} compact tone="soft" style={styles.wordTool}
          onPress={() => draw({ ...art, covered: covered.size ? [] : tokens.flatMap(w => w.number ? [w.number] : []) })} />
        {highlights.size > 0 && <Action icon={RotateCcw} compact style={styles.wordTool} label={t('إزالة الألوان', 'Clear colors')}
          tone="quiet" onPress={() => draw({ ...art, highlight: [] })} />}
      </Row>
      <Label size={14} ink={color.muted}>{brush === 'highlight'
        ? t('المس الكلمة لتلوينها أو إزالة لونها.', 'Tap a word to highlight it or remove its color.')
        : t('المس الكلمة لإخفائها أو كشفها.', 'Tap a word to cover or reveal it.')}</Label>
      {verse.bismillah && <Verse center size={22} ink={color.forest}>{verse.bismillah}</Verse>}
      <View style={styles.words}>
        {tokens.map((word, idx) => {
          const i = word.number;
          if (!i) return <Verse size={23} key={idx}>{word.text}</Verse>;
          const hidden = covered.has(i);
          const highlighted = highlights.has(i);
          const accessibility = hidden ? t('اكشف الكلمة ', 'Reveal word ') + n(i)
            : word.text + (highlighted ? t('، ملوّنة', ', highlighted') : '');
          return (
            <BoardButton key={idx} label={accessibility} selected={highlighted && !hidden}
              onPress={() => draw(toggleBrush(art, hidden ? 'covered' : brush, i))}
              style={[styles.word, highlighted && styles.highlight, hidden && styles.cover]}>
              {hidden ? <Label size={16} weight="medium" ink={color.muted} center>{n(i)}</Label>
                : <Verse size={large ? 30 : 25} center>{word.text}</Verse>}
            </BoardButton>
          );
        })}
      </View>
    </View>
  );

  return (
    <>
      <SaveNotice {...document} board />
      {shown && (
        <View style={{ flexDirection: wide ? row : 'column', gap: 12, alignItems: wide ? 'flex-start' : 'stretch' }}>
          <Card style={{ flex: wide ? 1.5 : undefined, minWidth: 0, padding: wide ? 14 : 8 }}>
            <BoardCanvas {...canvas} onEnlarge={() => setLarge(true)} />
          </Card>
          <Card style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>
            <SmallTitle>{wordTitle}</SmallTitle>
            {words}
            {playback}
            <Field label={t('ملاحظاتي على الآية', 'My notes on this ayah')}
              multiline value={note} maxLength={2000} onChangeText={s => change(art, s)}
              textAlignVertical="top" style={{ minHeight: 110 }}
              placeholder={t('اكتب ما تريد تذكّره…', 'What do you want to remember?')} />
            {status === 'ready' && <Label size={13} ink={color.muted}>
              {t('تُحفظ الكتابة تلقائيًا على هذا الجهاز لكل آية.', 'Each ayah’s work is saved automatically on this device.')}
            </Label>}
          </Card>
        </View>
      )}
      {large && (
        <Sheet width={1200} title={t('السبورة الذكية', 'Whiteboard')} subheading={ayahName(verse, lang)}
          onClose={() => setLarge(false)} full>
          <SaveNotice {...document} board />
          {shown && <>
            <BoardCanvas {...canvas} />
            <SmallTitle>{wordTitle}</SmallTitle>
            {words}
          </>}
        </Sheet>
      )}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  navigation: { minHeight: 44, justifyContent: 'space-between' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  shortNav: { paddingHorizontal: 3, gap: 3, minWidth: 44 },
  wordTool: { minWidth: 44, paddingHorizontal: 7, gap: 4 },
  words: { flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 5 },
  word: {
    paddingHorizontal: 9, minWidth: 46, minHeight: 55, justifyContent: 'center', alignItems: 'center',
    borderRadius: 10, borderWidth: 1, borderColor: color.line, backgroundColor: color.paper,
  },
  highlight: { backgroundColor: pick('#FFECB6','#4A3B16'), borderColor: pick('#D9B667','#A88B45') },
  cover: { backgroundColor: pick('#EDF3EF','#1D302B'), borderColor: pick('#9CB6A8','#55756A'), borderStyle: 'dashed' },
}));
