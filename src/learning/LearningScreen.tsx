import React, { useMemo, useState } from 'react';
import {
  Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import {
  BookMarked, BookOpen, ChevronDown, ClipboardList, Gamepad2, Link2, Presentation,
  type LucideIcon,
} from 'lucide-react-native';
import { themed, accents, toneFor } from '../ui/palette';
import { getAyahByKey, quranSource } from '../../packages/quran';
import { Reader } from './Reader';
import { Games, PracticeDetails } from './Games';
import { Whiteboard } from './Whiteboard';
import { LinkPractice } from './LinkPractice';
import { QuizSheet, RecallSheet } from './PracticeSheet';
import { MatchSheet } from './MatchSheet';
import { PassagePicker, type SavedTab } from './PassagePicker';
import { Action, AlertNote, color, explicitFlow, Label, LanguageContext, Row, SaveNotice, Sheet, useUI, webPressed } from './ui';
import {
  assignedRange, atStart, passageHeading, passageId, restoreBook, validAssignment,
} from './study';
import { collectMarks, markedKeys, restoreMarks } from './marks';
import { studentKey } from './storage';
import { useDocument } from './useDocument';
import { beginRecall } from './rounds';
import type { LearningScreenProps, LearningTab, Practice, ReadingPosition } from './types';

export function LearningScreen(props: LearningScreenProps) {
  const assignmentId = validAssignment(props.assignment) ? passageId(assignedRange(props.assignment)) : '';
  const entry = props.openAssignment && assignmentId ? props.openListening ? 'listen' : 'assigned' : 'resume';
  return (
    <LanguageContext.Provider value={props.lang}>
      <Session key={[studentKey(props.studentId), assignmentId, props.initialTab, props.initialGame, entry].join('/')} {...props} />
    </LanguageContext.Provider>
  );
}

function Session({ lang, studentId, assignment, homework, openAssignment, openListening, planTask, initialTab = 'mushaf', initialGame, studentName, teacherMarks, markHistory,
  onBack, onProgress, onScrollTop, onShareDraft, onTabChange }: LearningScreenProps) {
  const { row, t, n } = useUI();
  const { width } = useWindowDimensions();
  const [actual, setActual] = useState(0);
  const space = actual || (width >= 1024 ? width - 344 : width - 32);
  const wide = space >= 750;
  const narrow = space < 500;
  const showCover = space >= 340;
  const [tab, setTab] = useState<LearningTab>(initialTab);
  const [activity, openActivity] = useState<'read' | 'tafsir' | 'hidden' | 'listen' | undefined>(() =>
    initialTab === 'mushaf' && openListening && openAssignment && validAssignment(assignment) ? 'listen' : undefined);
  const [picker, setPicker] = useState<'search' | SavedTab>();
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [replacement, setReplacement] = useState<Practice>();
  const [dismissBadRange, dismiss] = useState(false);
  const document = useDocument(studentKey(studentId) + 'notebook',
    (value, replacing) => restoreBook(value, assignment, !replacing && openAssignment));
  const { value: book, edit, status } = document;
  const assigned = validAssignment(assignment) ? assignedRange(assignment) : undefined;
  const assignedNow = !!assigned && passageId(assigned) === passageId(book.position.passage);
  const teacher = useMemo(() => restoreMarks(teacherMarks), [teacherMarks]);
  const combined = useMemo(() => {
    const marked = collectMarks(book, teacher);
    return { ...book, difficult: markedKeys(marked, 'practice'), mastered: markedKeys(marked, 'mastered') };
  }, [book, teacher]);
  if (status === 'loading' || status === 'read-error') return <SaveNotice {...document} />;

  function switchTab(next: LearningTab) {
    openActivity(undefined);
    setTab(next);
    onTabChange?.(next);
    onScrollTop?.();
  }

  function choose(position: ReadingPosition, board = false) {
    edit(b => ({ ...b, position }));
    if (board) switchTab('board');
    else onScrollTop?.();
    setPicker(undefined);
  }

  function start(next: Practice) {
    if (book.practice) {
      setReplacement(next);
      return;
    }
    edit(b => ({ ...b, practice: next }));
    setPracticeOpen(true);
  }

  const compactHeading = narrow && (tab === 'board' || tab === 'mushaf' && space < 330);
  const currentPage = tab === 'mushaf' && narrow && book.position.passage.kind !== 'page'
    ? getAyahByKey(book.position.key)?.page : undefined;
  const practice = book.practice;
  const practiceProps = {
    edit, reciterId: book.audio.reciterId, onClose: () => setPracticeOpen(false), onProgress,
  };
  const pickerOpen = picker !== undefined;
  const key = passageId(book.position.passage);

  return (
    <View style={[styles.container, narrow && { gap: 8 }]} testID="learning-screen"
      onLayout={e => setActual(Math.round(e.nativeEvent.layout.width))}>
      <SaveNotice {...document} />
      {assignment && !assigned && !dismissBadRange && (
        <View style={{ gap: 6 }}>
          <AlertNote warning>{t(
            'أرقام الآيات في الورد غير صحيحة. راجع الخطة أو اختر بنفسك.',
            'The assigned ayah numbers are invalid. Check the plan or choose your own passage.',
          )}</AlertNote>
          <Row>
            <Action label={t('رجوع', 'Back')} compact onPress={onBack} />
            <Action label={t('اختر وردًا', 'Choose passage')} compact
              onPress={() => { dismiss(true); setPicker('search'); }} />
          </Row>
        </View>
      )}
      <View style={[styles.tabs, { flexDirection: row }, narrow && { padding: 3 }]}>
        {([
          ['mushaf', t('المصحف', 'Reader'), t('مصحف الطالب', 'Quran reader'), BookOpen],
          ['link', t('الربط', 'Link'), t('ربط الآيات', 'Link ayahs'), Link2],
          ['games', t('الألعاب', 'Games'), t('ألعاب الحفظ', 'Games'), Gamepad2],
          ['board', t('السبورة', 'Board'), t('السبورة الذكية', 'Whiteboard'), Presentation],
        ] as const).map(([id, short, full, icon]) => (
          <Mode key={id} onPress={() => switchTab(id)} active={id === tab} id={id}
            label={narrow ? short : full} full={full} icon={icon} stacked={space < 665} />
        ))}
      </View>
      <View style={{ flexDirection: narrow ? 'column' : row, alignItems: narrow ? 'stretch' : 'center', gap: 8 }}>
        <Row style={{ flex: narrow ? undefined : 1 }}>
          {showCover && !compactHeading && <View style={[styles.book, { width: narrow ? 39 : 45, height: narrow ? 39 : 45 }]}>
            <BookMarked size={22} color={color.forest} />
          </View>}
          <View style={{ flex: 1 }}>
            {!compactHeading && <Label size={13} ink={color.muted}>
              {assignedNow ? t('ورد الحلقة', 'Assigned lesson') : t('وردك الحالي', 'Your passage')}
              {!!studentName && ' · ' + studentName}
              {currentPage && ' · ' + t('ص ', 'p. ') + n(currentPage)}
            </Label>}
            <Label size={narrow ? 17 : 19} weight="bold" ink={color.forest} title>
              {passageHeading(book.position.passage, lang, space, showCover && !compactHeading)}
            </Label>
          </View>
          {compactHeading && !!currentPage && <Label size={13} weight="medium" ink={color.muted}>
            {t('ص ', 'p. ') + n(currentPage)}
          </Label>}
          {narrow && <Action label={t('تغيير', 'Change')} accessibilityLabel={t('تغيير الورد', 'Change passage')}
            compact icon={ChevronDown} onPress={() => setPicker('search')} />}
        </Row>
        {assigned && !assignedNow && (
          <Action label={t('ورد الحلقة', 'My lesson')} icon={ClipboardList} compact
            onPress={() => choose(atStart(assigned))} tone="soft" />
        )}
        {!narrow && <Action label={t('تغيير الورد', 'Change passage')} icon={ChevronDown}
          onPress={() => setPicker('search')} compact />}
      </View>
      {practice && !practiceOpen && tab !== 'games' && (
        <Row style={[styles.resume, practice.kind !== 'recall' && { backgroundColor: color.lilac }]}>
          <PracticeDetails round={practice} compact />
          <Action label={t('أكمل التدريب', 'Resume')} onPress={() => setPracticeOpen(true)}
            tone={practice.kind === 'recall' ? 'plain' : 'playSoft'} compact style={{ flexShrink: 0 }} />
        </Row>
      )}
      {(tab === 'mushaf' || !!activity) && (
        <Reader markHistory={markHistory} activityOnly={tab === 'games'}
          initialActivity={activity === 'listen' ? 'read' : activity} listening={activity === 'listen' && assignedNow}
          closeActivity={activity ? () => {
            if (activity === 'listen') onTabChange?.('mushaf');
            openActivity(undefined);
          } : undefined} book={book} edit={edit} teacher={teacher} wide={wide} narrow={narrow} onScrollTop={onScrollTop}
          planTask={openAssignment && assignedNow ? planTask : undefined}
          onSaved={() => setPicker('bookmarks')} onProgress={onProgress} onReview={keys => start(beginRecall(keys))}
          pickerOpen={pickerOpen || practiceOpen || !!replacement} />
      )}
      {tab === 'games' && (
        <Games initialGame={initialGame} onActivity={openActivity} book={book} wide={wide} teacher={teacher} practiceOpen={practiceOpen} onResume={() => setPracticeOpen(true)}
          onStart={start} onChoose={() => setPicker('search')} />
      )}
      {tab === 'board' && (
        <Whiteboard key={key} studentId={studentId} book={book} edit={edit} wide={wide}
          onSaved={() => setPicker('boards')} pickerOpen={pickerOpen || practiceOpen} onShareDraft={onShareDraft} />
      )}
      {tab === 'link' && (
        <LinkPractice key={key} book={book} edit={edit} wide={wide} pickerOpen={pickerOpen || practiceOpen}
          onProgress={onProgress} onScrollTop={onScrollTop} onRead={() => switchTab('mushaf')} />
      )}
      <SourceLink />
      {picker && (
        <PassagePicker studentId={studentId} book={combined} homework={homework} assigned={assigned} onClose={() => setPicker(undefined)}
          onChoose={choose} showSaved={picker === 'search' ? undefined : picker} />
      )}
      {practiceOpen && practice?.kind === 'quiz' && <QuizSheet {...practiceProps} round={practice} />}
      {practiceOpen && practice?.kind === 'recall' && <RecallSheet {...practiceProps} round={practice} />}
      {practiceOpen && practice?.kind === 'match' && <MatchSheet {...practiceProps} round={practice} />}
      {replacement && (
        <Sheet title={t('عندك تدريب لم يكتمل', 'Unfinished practice')} onClose={() => setReplacement(undefined)}>
          {practice && <PracticeDetails round={practice} />}
          <Label>{t(
            'بدء تدريب جديد سيُنهي التدريب السابق. تظل علامات المراجعة محفوظة.',
            'Starting a new session ends the previous one. Your practice marks will stay.',
          )}</Label>
          <Action label={t('أكمل التدريب السابق', 'Resume previous session')} tone="primary"
            onPress={() => { setReplacement(undefined); setPracticeOpen(true); }} />
          <Action label={t('ابدأ تدريبًا جديدًا', 'Start new session')} tone="plain"
            onPress={() => {
              edit(v => ({ ...v, practice: replacement }));
              setReplacement(undefined);
              setPracticeOpen(true);
            }} />
        </Sheet>
      )}
    </View>
  );
}

function Mode({ active, onPress, icon: Icon, label, full, stacked, id }: {
  active: boolean; onPress: () => void; icon: LucideIcon; label: string; full: string; stacked: boolean; id: LearningTab;
}) {
  const { row } = useUI();
  const accent = accents[toneFor('learning', id)];
  const ink = active ? color.onSolid : accent.ink;
  const [focus, setFocus] = useState(false);
  const [hover, setHover] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={label === full ? undefined : full}
      accessibilityState={{ selected: active }} {...webPressed(active)}
      onPress={onPress} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={({ pressed }) => [
        styles.tab, { flexDirection: stacked ? 'column' : row, gap: stacked ? 1 : 8 }, stacked && { paddingVertical: 3 },
        active && { backgroundColor: accent.solid, borderColor: accent.solid },
        hover && !active && { backgroundColor: accent.soft },
        focus && { borderColor: color.focus }, pressed && { opacity: 0.75 },
      ]}>
      <Icon color={ink} size={stacked ? 20 : 21} strokeWidth={1.95} />
      <Label size={stacked ? 13 : 15} center weight={active ? 'bold' : 'medium'} ink={ink}>
        {label}
      </Label>
    </Pressable>
  );
}

function SourceLink() {
  const { t } = useUI();
  const [failed, setFailed] = useState(false);
  const link = Platform.OS === 'web'
    ? { href: quranSource.url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
    : { onPress: () => {
        setFailed(false);
        void Linking.openURL(quranSource.url).catch(() => setFailed(true));
      } };
  return (
    <View style={{ alignItems: 'center', paddingVertical: 5 }}>
      <Text accessibilityRole="link" {...link} style={styles.source}>
        {t('النص القرآني من مشروع تنزيل', 'Quran text by Tanzil Project')}
      </Text>
      {failed && <AlertNote>{t('تعذّر فتح الرابط. الموقع هو ', 'Could not open ') + quranSource.url}</AlertNote>}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  container: { ...explicitFlow, gap: 14, minWidth: 0, width: '100%' },
  tabs: { gap: 3, backgroundColor: color.white, borderWidth: 1, borderColor: color.line,
    borderRadius: 17, padding: 5, alignItems: 'stretch' },
  tab: { minHeight: 46, minWidth: 0, flex: 1, paddingHorizontal: 2, paddingVertical: 7, borderWidth: 1,
    borderColor: 'transparent', borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  book: { borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: color.mint },
  source: { color: color.muted, fontSize: 13, fontFamily: 'AwtadMedium', lineHeight: 22,
    textDecorationLine: 'underline', paddingVertical: 10, textAlign: 'center' },
  resume: { padding: 9, justifyContent: 'space-between', borderRadius: 15, backgroundColor: color.mint },
}));
