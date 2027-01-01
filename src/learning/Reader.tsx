import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  Bookmark, BookmarkCheck, BookOpenCheck, Check, ChevronLeft, ChevronRight,
  ChevronsUpDown, EyeOff, Focus, GraduationCap, Highlighter, LibraryBig, ListChecks, Maximize2, RotateCcw, Settings2, Type,
} from 'lucide-react-native';
import { themed, pick, accents } from '../ui/palette';
import { getAyahByKey, reciters, type Ayah } from '../../packages/quran';
import { Action, Card, color, Label, Line, Row, Sheet, SmallTitle, useUI, Verse, webPressed } from './ui';
import {
  adjacentAyah, adjacentPage, atAyah, ayahName, loadPassage, numberText, pageSlice,
  passageId, passageName, surahName, updateKeys, withKey,
} from './study';
import { MarginStar, PageCorner } from './Ornaments';
import { AudioPrefs, RecitationOptions, ReciteButton } from './Recite';
import { useRecital } from './useRecital';
import type { Edit } from './useDocument';
import type { LearningMark, LearningProgress, LearningScreenProps, Notebook, ReaderSize, ReadingPosition } from './types';
import { collectMarks, markAyah, markedKeys, overallStatus, type AyahMarks } from './marks';
import { ColoredText, MarkLegend, MarkSheet } from './WordMarks';
import { MarkProgress } from './MarkProgress';
import { HiddenWords, TafsirPane } from './AyahTools';
import { FocusTimer, ReaderTool, TimerTool } from './StudyTimer';

// Keep variants recognisable, including the two distinct teaching recordings.
const shortReciters: Record<typeof reciters[number]['id'], readonly [string, string]> = {
  husary: ['الحصري', 'Al-Husary'],
  minshawy: ['المنشاوي', 'Al-Minshawy'],
  alafasy: ['العفاسي', 'Alafasy'],
  'abdul-basit': ['عبد الباسط', 'Abdul Basit'],
  muaiqly: ['المعيقلي', 'Al-Muaiqly'],
  sudais: ['السديس', 'Al-Sudais'],
  ayyoub: ['أيوب', 'Ayyoub'],
  'husary-mujawwad': ['الحصري · مجوّد', 'Al-Husary · Mujawwad'],
  'husary-muallim': ['الحصري · المعلّم', 'Al-Husary · Teaching'],
};

type AyahView = 'read' | 'hidden' | 'tafsir';

type Props = {
  book: Notebook;
  edit: Edit<Notebook>;
  wide: boolean;
  narrow: boolean;
  pickerOpen: boolean;
  teacher: readonly LearningMark[];
  markHistory?: LearningScreenProps['markHistory'];
  initialActivity?: AyahView;
  activityOnly?: boolean;
  listening?: boolean;
  closeActivity?: () => void;
  onSaved: () => void;
  planTask?: LearningScreenProps['planTask'];
  onProgress?: (event: LearningProgress) => void;
  onReview: (keys: readonly string[]) => void;
  onScrollTop?: () => void;
};

export function Reader({
  book, edit, markHistory, initialActivity, activityOnly, listening, closeActivity, wide, narrow,
  teacher, pickerOpen, onSaved, onProgress, onReview, onScrollTop, planTask,
}: Props) {
  const { ar, n, lang, t, row } = useUI();
  const dimensions = useWindowDimensions();
  const short = dimensions.height < 500 && dimensions.width >= 500;
  const { position, audio } = book;
  const { key, passage } = position;
  const ayah = getAyahByKey(key)!;
  const reciter = reciters.find(r => r.id === audio.reciterId)!;
  const recital = useRecital(audio.reciterId);
  const [showTools, setShowTools] = useState(false);
  const [reading, setReading] = useState(false);
  const pageScroll = useRef<ScrollView>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [marking, setMarking] = useState(false);
  const [focusMode, setFocusMode] = useState<AyahView | undefined>(initialActivity);
  const listenToPlan = !!listening && focusMode === 'read';
  const [listened, setListened] = useState<string>();
  const heardPassage = listened === passageId(passage);
  const listenTask = planTask?.kind === 'listen' ? planTask : undefined;
  const [progressOpen, setProgressOpen] = useState(false);
  const focusScroll = useRef<ScrollView>(null);
  const verses = useMemo(() => loadPassage(passage), [passage]);
  const visible = pageSlice(position);
  const read = useMemo(() => new Set(book.read), [book.read]);
  const count = verses.filter(v => read.has(v.key)).length;
  const allRead = count === verses.length;
  const finishedPage = visible.every(v => read.has(v.key));
  const bookmarked = book.bookmarks.includes(key);
  const hard = book.difficult.includes(key);
  const byKey = useMemo(() => collectMarks(book, teacher), [book, teacher]);
  const forPractice = markedKeys(byKey, 'practice');
  const currentMarks = byKey.get(key);
  const marked = overallStatus(currentMarks);
  const individual = !!currentMarks && currentMarks.whole !== marked;
  const marks = book.bookmarks.length;
  const pageHasMarks = visible.some(v => byKey.has(v.key));
  const activeIndex = verses.findIndex(a => a.key === key);
  const next = adjacentPage(position, 1);
  const previous = adjacentPage(position, -1);
  const nextAyah = adjacentAyah(position, 1);
  const previousAyah = adjacentAyah(position, -1);
  const size = ({ normal: narrow ? 23 : 27, large: narrow ? 28 : 32, larger: narrow ? 33 : 38 })[book.size];
  const cycle: Record<ReaderSize, ReaderSize> = { normal: 'large', large: 'larger', larger: 'normal' };

  function move(to: ReadingPosition | undefined, scroll = false) {
    if (!to) return;
    recital.stop();
    edit(v => ({ ...v, position: to }));
    if (scroll) onScrollTop?.();
  }

  function openMode(view: AyahView) {
    // A single-ayah preview cannot become the assigned queue by switching tabs.
    if (view !== focusMode && (focusMode || view !== 'read')) recital.stop();
    setFocusMode(view);
    focusScroll.current?.scrollTo({ y: 0, animated: false });
  }

  useEffect(() => {
    if (reading) pageScroll.current?.scrollTo({ y: 0, animated: false });
  }, [ayah.page, reading]);

  // A queued track may never play. Keep the last heard ayah selected until
  // playback actually starts, and retire the queue when returning to My lesson.
  const playingKey = recital.state.key;
  const audioPassage = useRef(passage);
  const trackIndex = playingKey ? verses.findIndex(a => a.key === playingKey) : -1;
  // Follow both playback and completion, since a short clip can finish
  // between renders. A late callback must never move a different passage.
  const followAyah = useCallback((heard: string) => {
    edit(v => v.position.passage !== passage || v.position.key === heard ? v : {
      ...v, position: { passage, key: heard },
    });
  }, [edit, passage]);
  useEffect(() => { focusScroll.current?.scrollTo({ y: 0, animated: false }); }, [key, settingsOpen]);
  useEffect(() => {
    const changed = audioPassage.current !== passage;
    audioPassage.current = passage;
    if (pickerOpen || changed) {
      if (playingKey) recital.stop();
    } else if (playingKey && trackIndex >= 0 && recital.state.phase === 'playing') {
      followAyah(playingKey);
    }
  }, [passage, pickerOpen, playingKey, trackIndex, recital.state.phase, recital.stop, followAyah]);

  useEffect(() => {
    if (Platform.OS !== 'web' || settingsOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (!focusMode && !reading && (!target?.closest?.('[data-testid="learn-reader"]') || document.querySelector('[role="dialog"]'))) return;
      if (target?.closest?.('input, textarea, [role="radio"], [role="tab"], [contenteditable="true"]')) return;
      e.preventDefault();
      const forward = e.key === (ar ? 'ArrowLeft' : 'ArrowRight');
      if (focusMode) move(forward ? nextAyah : previousAyah);
      else move(forward ? next : previous, !reading);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function toggleRead() {
    const keys = visible.map(a => a.key);
    // Only report a completion accepted by this pupil's current notebook.
    // A repeated tap or a callback from a closed session must be a no-op.
    let completed = false;
    edit(v => {
      if (v.position.passage !== passage || !keys.includes(v.position.key) || v.read !== book.read) return v;
      const updated = updateKeys(v.read, keys, !finishedPage);
      completed = !finishedPage && !allRead && verses.every(a => updated.includes(a.key));
      return { ...v, read: updated };
    });
    if (completed) onProgress?.({ type: 'read', label: passageName(passage, lang) });
  }

  function play() {
    const tracks = audio.mode === 'single' ? [ayah] : verses.slice(activeIndex);
    recital.start(tracks, audio.repeat, followAyah);
  }

  function playAssignment() {
    setListened(undefined);
    recital.start(verses, audio.repeat, followAyah, () => {
      setListened(passageId(passage));
      focusScroll.current?.scrollTo({ y: 0, animated: false });
    });
  }

  function audioSettings() {
    recital.stop();
    setSettingsOpen(true);
  }

  function review(list: string[]) {
    recital.stop();
    onReview(list);
  }

  const playLabel = audio.mode === 'single' || activeIndex === verses.length - 1
    ? t('استمع للآية', 'Listen to this ayah')
    : activeIndex === 0 ? t('استمع للورد', 'Play passage') : t('استمع من هنا', 'Play from here');
  const enlarge = <Action compact icon={Type}
    label={book.size === 'larger' ? t('الحجم الأصلي', 'Reset size') : t('تكبير الخط', 'Larger text')}
    onPress={() => edit(v => ({ ...v, size: cycle[v.size] }))} />;
  const bookmark = (inHeader = false) => <Action compact icon={bookmarked ? BookmarkCheck : Bookmark}
    style={narrow && styles.paperAction}
    iconOnly={inHeader && dimensions.width / Math.max(1, dimensions.fontScale) < 350}
    label={bookmarked ? t('إزالة العلامة', 'Unmark') : t('ضع علامة', 'Bookmark')}
    tone={bookmarked ? 'selected' : 'plain'} checked={bookmarked}
    onPress={() => edit(v => ({ ...v, bookmarks: withKey(v.bookmarks, key, !bookmarked) }))} />;

  const details = (
    <Label size={13} ink={color.muted} weight="medium">
      {t('الجزء ', 'Juz ') + n(ayah.juz) + '  ·  ' + t('الحزب ', 'Hizb ') + n(ayah.hizb)
        + '  ·  ' + t('صفحة ', 'Page ') + n(ayah.page)}
    </Label>
  );
  const savedBookmarks = <Action compact icon={Bookmark} label={t('علاماتي', 'Bookmarks') + (marks ? ' · ' + n(marks) : '')}
    onPress={() => { recital.stop(); onSaved(); }} tone="quiet" />;
  const studyTools = (
    <Row gap={5} style={{ alignItems: 'stretch' }}>
      <ReaderTool icon={Focus} label={t('آية واحدة', 'One ayah')}
        onPress={() => openMode('read')} />
      <ReaderTool icon={EyeOff} label={t('إخفاء', 'Hide')} accessibilityLabel={t('إخفاء الكلمات', 'Hide words')}
        onPress={() => openMode('hidden')} />
      <ReaderTool icon={LibraryBig} label={t('التفسير', 'Tafsir')} onPress={() => openMode('tafsir')} />
      <TimerTool timer={book.timer} update={timer => edit(b => ({ ...b, timer }))} />
    </Row>
  );
  const paper = (
    <>
      <View style={[styles.paper, narrow ? styles.smallPaper : { paddingHorizontal: 24 }]}>
        <PageCorner /><PageCorner right /><PageCorner bottom /><PageCorner right bottom />
        <Row gap={5} style={{ justifyContent: 'space-between', paddingHorizontal: 3 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            {(!narrow || reading) && details}
            <Row wrap gap={5}>
              <View style={styles.currentTag}>
                <Label size={13} weight="bold" ink={color.honey} center live>
                  {t('الآية ', 'Ayah ') + n(ayah.ayah)}
                </Label>
              </View>
              {pageHasMarks && (!narrow || reading) && <MarkLegend compact={narrow} />}
            </Row>
            {narrow && !reading && visible.length > 1 && (
              <Label size={13} ink={color.muted}>{t('المس آية', 'Tap an ayah')}</Label>
            )}
          </View>
          {!reading && bookmark()}
          {!reading && <Action compact icon={Maximize2} label={t('ملء الشاشة', 'Full screen')}
            accessibilityLabel={t('قراءة بملء الشاشة', 'Full-screen reading')} tone="soft"
            style={narrow && styles.paperAction}
            onPress={() => setReading(true)} />}
        </Row>
        {pageHasMarks && narrow && !reading && showTools && <Row style={{ justifyContent: 'center' }}><MarkLegend compact /></Row>}
        <QuranPage visible={visible} current={ayah} size={size} single={false} byKey={byKey}
          titleAbove={narrow && !reading && passage.kind === 'range' && dimensions.width < 360}
          onSelect={a => move({ passage, key: a.key })} />
        {pageHasMarks && narrow && !reading && !showTools && <Row style={{ justifyContent: 'center' }}><MarkLegend compact /></Row>}
        <Row style={{ justifyContent: 'center', flexWrap: 'wrap', paddingHorizontal: 6 }}>
          <Label weight="medium" size={14} ink={color.forest} center live>
            {ayahName(ayah, lang)}
          </Label>
          {ayah.sajdah && <Label size={14} weight="bold" ink={color.honey}>{t('سجدة تلاوة', 'Sajdah')}</Label>}
          {marked && <Label live size={13} weight="medium" ink={marked === 'practice' ? color.red : color.action}>
            {individual
              ? marked === 'practice' ? t('كلمات للمراجعة', 'Words to practise') : t('أتقنت الكلمات المحددة', 'Marked words mastered')
              : marked === 'practice' ? t('للمراجعة', 'Practise') : t('تمّ إتقانها', 'Mastered')}
          </Label>}
          {bookmarked && <View accessibilityRole="image" accessibilityLabel={t('عليها علامة', 'Bookmarked')}>
            <BookmarkCheck color={color.action} size={17} />
          </View>}
        </Row>
      </View>

      {(previous || next) && (
        <Row>
          <Action fill compact icon={ar ? ChevronRight : ChevronLeft}
            label={t('الصفحة السابقة', 'Previous page')}
            onPress={() => move(previous, !reading)} disabled={!previous} />
          <Action fill compact icon={ar ? ChevronLeft : ChevronRight}
            label={t('الصفحة التالية', 'Next page')}
            onPress={() => move(next, !reading)} disabled={!next} />
        </Row>
      )}
    </>
  );
  const reader = (
    <View style={{ gap: 10, flex: wide ? 1 : undefined, minWidth: 0 }}>
      {!reading && paper}
      {narrow && !showTools && studyTools}
      <Row wrap gap={7}>
        {enlarge}
        <Action compact icon={Highlighter} label={t('تحديد الأخطاء', 'Mark words')}
          onPress={() => { recital.stop(); setMarking(true); }} />
      </Row>
    </View>
  );

  const [reciterFocus, setReciterFocus] = useState(false);
  const reciterName = (ar ? reciter.nameAr : reciter.nameEn) + (audio.repeat > 1 ? '  ×' + n(audio.repeat) : '');
  const beside = narrow && recital.state.phase === 'idle' && dimensions.fontScale <= 1.25;
  const compactAudio = beside && !showTools;
  const playback = (
    <View style={{ gap: narrow ? 6 : 9 }}>
      <View style={{ flexDirection: beside ? row : 'column', alignItems: 'stretch', gap: 6 }}>
        <View style={beside && { flex: ar && dimensions.width < 360 ? 1.48 : 1.15, minWidth: 0, justifyContent: 'center' }}>
          <ReciteButton recital={recital} onPlay={play} primary compact={beside} stretch={beside} label={playLabel} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={compactAudio || Platform.OS !== 'web'
          ? t('تغيير القارئ', 'Change reciter') + ' ' + reciterName : undefined}
          accessibilityHint={t('إعدادات التلاوة والتكرار', 'Recitation settings and repeats')}
          onPress={audioSettings}
          onFocus={() => setReciterFocus(true)} onBlur={() => setReciterFocus(false)}
          testID="learn-reciter" style={({ pressed }) => [
            styles.reciter, beside && { flex: 1.2 }, reciterFocus && { borderColor: accents.listen.ink },
            pressed && { backgroundColor: accents.listen.soft },
          ]}>
          <Row gap={6} style={{ justifyContent: 'center' }}>
            {(compactAudio || !beside || dimensions.width >= 380) && <Settings2 size={16} color={accents.listen.ink} />}
            <Label center size={14} weight="bold" ink={accents.listen.ink}>
              {compactAudio ? shortReciters[reciter.id][ar ? 0 : 1] : t('تغيير القارئ', 'Change reciter')}
            </Label>
          </Row>
          {!compactAudio && <Label size={13} weight="medium" ink={color.ink} center>{reciterName}</Label>}
        </Pressable>
        {narrow && <Action compact icon={ChevronsUpDown} label={t('أدوات', 'Tools')} checked={showTools}
          tone={showTools ? 'selected' : 'plain'} style={{ paddingHorizontal: 6, gap: 3 }}
          onPress={() => setShowTools(v => !v)} />}
      </View>
      {trackIndex >= 0 ? (
        <Label size={13} ink={color.muted} center live>
          {ayahName(verses[trackIndex], lang)}
          {audio.repeat > 1 && '  ·  ' + n(recital.state.pass) + t(' من ', ' of ') + n(audio.repeat)}
        </Label>
      ) : !narrow && <Label size={13} ink={color.muted} center>
        {audio.mode === 'single' ? t('آية واحدة', 'One ayah') : t('حتى نهاية الورد', 'To the end')}
      </Label>}
      {narrow && showTools && <Row wrap style={{ justifyContent: 'space-between' }}>{details}{savedBookmarks}</Row>}
      {(!narrow || showTools) && studyTools}
      {narrow && !reading && !focusMode && (book.timer.endAt !== undefined || book.timer.remainingMs < book.timer.duration * 1000)
        && <FocusTimer timer={book.timer} update={timer => edit(b => ({ ...b, timer }))} />}
    </View>
  );

  const listenResult = heardPassage && (
    <View style={{ gap: 6 }}>
      <Row>
        <Check size={18} color={color.action} />
        <Label weight="bold" ink={color.forest} live testID="assigned-listened">
          {t('أحسنت! استمعت إلى الورد كاملًا.', 'You listened to the whole passage!')}
        </Label>
      </Row>
      {listenTask && <Action compact icon={ListChecks} tone="primary"
        label={t('تسجيل الإنجاز في الخطة', 'Go to plan to mark done')} onPress={listenTask.open} />}
    </View>
  );

  const actions = (
    <Card style={styles.tools}>
      {wide && <><SmallTitle>{t('تلاوة الورد', 'Recitation')}</SmallTitle>{playback}<Line /></>}
      <Row style={{ justifyContent: 'space-between' }}>
        <SmallTitle>{t('الآيات التي قرأتها', 'Ayahs read')}</SmallTitle>
        <Label size={14} ink={allRead ? color.action : color.muted} weight="medium" live>
          {n(count) + t(' من ', ' of ') + n(verses.length)}
        </Label>
      </Row>
      <Action onPress={toggleRead} compact icon={finishedPage ? RotateCcw : BookOpenCheck}
        label={finishedPage ? t('تراجع عن الإتمام', 'Undo completion')
          : visible.length === verses.length ? t('أتممت قراءة الورد', 'Mark passage read')
              : t('قرأت هذه الصفحة', 'Mark page read')}
        tone={finishedPage ? 'soft' : 'plain'} />
      {!focusMode && listenTask && heardPassage ? listenResult : allRead && <View style={{ gap: 8 }}>
        <Row>
          <Check size={18} color={color.action} />
          <Label weight="medium" ink={color.action} live>{!planTask ? t('أتممت قراءة الورد', 'Passage read')
            : planTask.kind === 'memorize'
              ? t('اكتملت القراءة. سجّل الحفظ في الخطة بعد إتمامه.', 'Reading complete. Mark memorization in your plan when ready.')
              : planTask.kind === 'revise'
                ? t('اكتملت القراءة. سجّل المراجعة في الخطة بعد إتمامها.', 'Reading complete. Mark revision in your plan when ready.')
                : t('اكتملت القراءة. سجّل الاستماع في الخطة بعد إتمامه.', 'Reading complete. Mark listening in your plan when ready.')}
          </Label>
        </Row>
        {planTask && <Action compact icon={ListChecks} tone="primary" label={t('تسجيل الإنجاز في الخطة', 'Go to plan to mark done')}
          onPress={planTask.open} />}
      </View>}
      <Action onPress={() => review(verses.map(a => a.key))} icon={GraduationCap} compact
        label={t('راجع من الذاكرة', 'Practise from memory')} tone="soft" />
      <Line />
      <SmallTitle>{t('دفتر الطالب', 'My notebook')}</SmallTitle>
      <Action compact icon={GraduationCap} label={t('ملخص التطور', 'Progress summary')} tone="soft"
        onPress={() => { recital.stop(); setProgressOpen(true); }} />
      <Action icon={ListChecks} compact checked={hard}
        label={hard ? t('إزالة من المراجعة', 'Remove from review') : t('أضف الآية للمراجعة', 'Add ayah to review')}
        onPress={() => edit(v => markAyah(v, key, hard ? undefined : 'practice'))}
        tone={hard ? 'selected' : 'plain'} />
      <Row wrap gap={6}>
        {(!narrow || !showTools) && savedBookmarks}
        {forPractice.length > 0 && (
          <Action compact icon={GraduationCap} label={t('مراجعة', 'Review') + ' · ' + n(forPractice.length)}
            onPress={() => review(forPractice)} tone="quiet" />
        )}
      </Row>
    </Card>
  );

  const readerPage = (
    <View style={{ gap: narrow ? 9 : 12 }} testID="learn-reader">
      {narrow ? playback : !wide && <Card style={{ padding: 12 }}>{playback}</Card>}
      <View style={{ gap: 14, minWidth: 0, flexDirection: wide ? row : 'column', alignItems: wide ? 'flex-start' : 'stretch' }}>
        {reader}
        <View style={{ width: wide ? 280 : undefined }}>{actions}</View>
      </View>
      {progressOpen && <MarkProgress history={markHistory} teacher={teacher} book={book}
        onClose={() => setProgressOpen(false)} onOpen={verse => {
          setProgressOpen(false);
          move(atAyah(verse, passage), true);
        }} />}
      {settingsOpen && !focusMode && <AudioPrefs value={audio} onChange={prefs => edit(v => ({ ...v, audio: prefs }))}
        onClose={() => setSettingsOpen(false)} />}
      {marking && <MarkSheet ayah={ayah} book={book} edit={edit} teacher={teacher} onClose={() => setMarking(false)} />}
      {reading && (
        <Sheet reading full width={930} title={ayahName(ayah, lang)} scrollRef={pageScroll}
          headerAction={bookmark(true)} onClose={() => { recital.stop(); setReading(false); }}
          footer={<>
            <FocusTimer timer={book.timer} update={timer => edit(b => ({ ...b, timer }))} />
            <ReciteButton recital={recital} compact primary onPlay={play} label={playLabel} />
          </>}>
          {paper}
          {enlarge}
        </Sheet>
      )}
    </View>
  );

  return (
    <>
      {!activityOnly && readerPage}
      {focusMode && (
        <Sheet title={settingsOpen ? t('إعدادات التلاوة', 'Recitation settings') : ayahName(ayah, lang)}
          subheading={settingsOpen ? passageName(passage, lang) : t('صفحة ', 'Page ') + n(ayah.page)}
          onClose={() => {
            if (settingsOpen) { setSettingsOpen(false); return; }
            recital.stop();
            setFocusMode(undefined);
            closeActivity?.();
          }} width={800} scrollRef={focusScroll}
          headerAction={!settingsOpen && bookmark(true)}
          footer={settingsOpen ? (
            <Action label={t('العودة للاستماع', 'Back to listening')} tone="primary" onPress={() => setSettingsOpen(false)} />
          ) : <>
            <FocusTimer timer={book.timer} update={timer => edit(b => ({ ...b, timer }))} />
            <View style={{ flexDirection: short ? row : 'column', gap: 8 }}>
              <View style={{ flex: short ? 1 : undefined }}>
                <ReciteButton recital={recital} primary compact={short} tone={listenToPlan && heardPassage && listenTask ? 'listenOutline' : 'audio'}
                  onPlay={listenToPlan ? playAssignment
                    : focusMode === 'read' ? play : () => recital.start([ayah], audio.repeat)}
                  label={listenToPlan ? t('استمع للورد كاملًا', 'Listen to full passage')
                    : focusMode === 'read' ? playLabel : t('استمع للآية', 'Listen to this ayah')} />
              </View>
              <Row style={{ alignItems: 'stretch', flex: short ? 1.15 : undefined }}>
                <Action fill compact icon={ar ? ChevronRight : ChevronLeft}
                  label={short ? t('السابقة', 'Previous') : t('الآية السابقة', 'Previous ayah')}
                  accessibilityLabel={t('الآية السابقة', 'Previous ayah')} style={{ paddingHorizontal: 5 }}
                  onPress={() => move(previousAyah)} disabled={!previousAyah} />
                <Action fill compact icon={ar ? ChevronLeft : ChevronRight}
                  label={short ? t('التالية', 'Next') : t('الآية التالية', 'Next ayah')}
                  accessibilityLabel={t('الآية التالية', 'Next ayah')} style={{ paddingHorizontal: 5 }}
                  onPress={() => move(nextAyah)} disabled={!nextAyah} />
              </Row>
            </View>
          </>}>
          {settingsOpen ? <RecitationOptions value={audio} fullPassage onChange={prefs => edit(v => ({ ...v, audio: prefs }))} /> : <>
            {listenToPlan && <View testID="assigned-listening" style={{ backgroundColor: color.mint, padding: 12, gap: 6, borderRadius: 14 }}>
              <Label weight="bold" ink={color.forest}>{t('ورد الاستماع · ', 'Listening task · ') + passageName(passage, lang)}</Label>
              {listenResult}
              {trackIndex >= 0 ? <Label size={14} ink={color.forest} live>
                {t('في الورد · ', 'Passage · ') + n(trackIndex + 1) + t(' من ', ' of ') + n(verses.length)}
                {audio.repeat > 1 && t(' · التكرار ', ' · Play ') + n(recital.state.pass) + t(' من ', ' of ') + n(audio.repeat)}
              </Label> : !heardPassage && <Label size={14} ink={color.forest}>{t('يحتاج الصوت إلى الإنترنت', 'Audio needs internet')}</Label>}
              <Action compact icon={Settings2} onPress={audioSettings} tone="plain"
                label={t('القارئ والتكرار', 'Reciter & repeats') + ' · ' + shortReciters[reciter.id][ar ? 0 : 1] + '\u00a0×' + n(audio.repeat)} />
            </View>}
            <Row gap={6} style={{ alignItems: 'stretch' }}>
              {([
                ['read', t('قراءة', 'Read')], ['hidden', t('إخفاء', 'Hide')], ['tafsir', t('التفسير', 'Tafsir')],
              ] as const).map(([id, label]) => (
                <Action key={id} compact fill label={label} checked={focusMode === id}
                  tone={focusMode === id ? 'selected' : 'soft'} onPress={() => openMode(id)} />
              ))}
            </Row>
            {focusMode === 'tafsir' && <TafsirPane key={key} ayah={ayah} size={size} />}
            {focusMode === 'hidden' ? <HiddenWords key={key} ayah={ayah} size={size} /> : (
              <>
                <View style={[styles.paper, { paddingHorizontal: 14 }]}>
                  <PageCorner /><PageCorner right /><PageCorner bottom /><PageCorner right bottom />
                  <QuranPage current={ayah} visible={[ayah]} size={size + 4} byKey={byKey} single />
                </View>
                {byKey.has(key) && <MarkLegend />}
              </>
            )}
            <Row wrap>{enlarge}</Row>
          </>}
        </Sheet>
      )}
    </>
  );
}

function QuranPage({ visible, current, size, single, onSelect, byKey, titleAbove }: {
  titleAbove?: boolean;
  visible: Ayah[]; current: Ayah; size: number; single: boolean; onSelect?: (a: Ayah) => void;
  byKey: ReadonlyMap<string, AyahMarks>;
}) {
  const { lang, t } = useUI();
  const groups = new Map<number, Ayah[]>();
  const mastered = new Set(markedKeys(byKey, 'mastered'));
  for (const a of visible) {
    const group = groups.get(a.surah) ?? [];
    group.push(a);
    groups.set(a.surah, group);
  }
  return (
    <View style={{ gap: 15, minHeight: single ? 135 : undefined, justifyContent: 'center' }}>
      {Array.from(groups, ([surah, verses]) => (
        <View key={surah} style={{ gap: 4 }}>
          {!titleAbove && <Row gap={10} style={{ justifyContent: 'center', flexDirection: 'row' }}>
            <MarginStar />
            <Label title center weight="bold" size={19} ink={color.forest}>
              {t('سورة ', '') + surahName(surah, lang)}
            </Label>
            <MarginStar flip />
          </Row>}
          {verses[0].bismillah && (
            <Verse center size={Math.max(21, size - 3)} ink={color.forest}>{verses[0].bismillah}</Verse>
          )}
          <Verse size={size} center={single || verses.length === 1}>
            {verses.map(a => (
              <Text key={a.key} onPress={onSelect ? () => onSelect(a) : undefined}
                {...(Platform.OS === 'web' && onSelect ? {
                  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                        (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    if (!event.repeat) onSelect(a);
                  },
                } : {})}
                testID={single ? undefined : 'learn-ayah-' + a.key}
                accessibilityLabel={Platform.OS === 'web' ? undefined : ayahName(a, lang) + '، ' + a.text}
                {...webPressed(single ? undefined : current.key === a.key)}
                accessibilityRole={single ? undefined : 'button'}
                accessibilityState={single ? undefined : { selected: current.key === a.key }}>
                <ColoredText ayah={a} marks={byKey.get(a.key)} inPassage />
                {'\u00a0'}<Text style={[{ color: color.honey, fontSize: size * 0.88 },
                  !single && current.key === a.key && styles.currentNumber]}>
                  {'﴿' + numberText(a.ayah, 'ar') + '﴾'}
                </Text>{!single && mastered.has(a.key) && (
                  <View aria-hidden testID={'learn-mastered-' + a.key} style={styles.masteryCheck}>
                    <Check size={16} strokeWidth={3} color={pick('#0E5944','#8FE3C4')} />
                  </View>
                )}{' '}
              </Text>
            ))}
          </Verse>
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  paper: {
    paddingVertical: 21, borderRadius: 20, gap: 12, minWidth: 0,
    borderWidth: 1, borderColor: pick('#DFD6BC','#4A4230'), backgroundColor: color.paper,
  },
  reciter: {
    minWidth: 0, minHeight: 44, paddingVertical: 4, paddingHorizontal: 4, justifyContent: 'center',
    borderWidth: 1.5, borderRadius: 13, borderColor: pick('#C7C8EF','#4B4C7E'), backgroundColor: pick('#F5F5FF','#20223D'),
  },
  smallPaper: { paddingHorizontal: 12, paddingVertical: 12, gap: 4 },
  paperAction: { flexDirection: 'column', gap: 1, paddingHorizontal: 4, paddingVertical: 4, minWidth: 44 },
  currentTag: {
    borderRadius: 12, borderWidth: 1, borderColor: pick('#C28D38','#C9984A'), paddingHorizontal: 5, backgroundColor: pick('#FFF1C9','#4A3814'),
  },
  // Keep the marker in the same RTL text run as its ayah, including its diacritics.
  // Keep the badge out of the passage text, including when copying a verse.
  masteryCheck: { width: 19, height: 16, alignItems: 'flex-start', flexDirection: 'row' },
  currentNumber: {
    color: pick('#704309','#FFDF9E'), backgroundColor: pick('#FFF1C9','#4A3814'),
    ...Platform.select({ web: { borderRadius: 12, borderWidth: 1, borderColor: pick('#C28D38','#C9984A') } }),
  },
  tools: { padding: 15, gap: 12 },
}));
