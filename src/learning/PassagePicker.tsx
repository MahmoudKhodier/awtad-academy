import React, { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import {
  ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, ClipboardList,
  FileText, Highlighter, LibraryBig, Search,
} from 'lucide-react-native';
import {
  getAyahByKey, getJuz, getPage, searchAyahs, searchSurahs, type Ayah, type Surah,
} from '../../packages/quran';
import { Action, AlertNote, color, Field, Label, Line, Row, Sheet, SmallTitle, useUI } from './ui';
import {
  assignedRange, validAssignment, passageId, atAyah, atStart, ayahName, numberText, parseNumber,
  parseReference, passageName, savedAyahs, surahName, surahSections,
} from './study';
import type { LearningScreenProps, Notebook, Passage, ReadingPosition } from './types';
import { boardKey, useBoardReferences } from './BoardReferences';
import { restoreBoard } from './ink';
import { useDocument } from './useDocument';
import { themed } from '../ui/palette';

type PickerTab = 'search' | 'index' | 'saved';
export type SavedTab = 'bookmarks' | 'difficult' | 'mastered' | 'boards';

interface Props {
  studentId: string;
  book: Notebook;
  assigned?: Passage;
  homework?: LearningScreenProps['homework'];
  onChoose: (position: ReadingPosition, board?: boolean) => void;
  onClose: () => void;
  showSaved?: SavedTab;
}

export function PassagePicker({ studentId, book, assigned, homework, onChoose, onClose, showSaved }: Props) {
  const { lang, t, n } = useUI();
  const [tab, setTab] = useState<PickerTab>(showSaved ? 'saved' : 'search');
  const [saved, setSaved] = useState<SavedTab>(showSaved ?? 'bookmarks');
  const [surah, setSurah] = useState<Surah>();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const [focused, setFocused] = useState(-1);
  const [markFilter, setMarkFilter] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const current = getAyahByKey(book.position.key)!;
  const marks = useMemo(() => savedAyahs(book[saved], markFilter), [book, markFilter, saved]);

  function top() {
    setFocused(-1);
    setLimit(12);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  function chooseSurah(s: Surah) {
    setSurah(s);
    top();
  }

  function openVerse(a: Ayah) { onChoose(atAyah(a, book.position.passage)); }

  function openSaved(a: Ayah) { onChoose(atAyah(a, book.position.passage), saved === 'boards'); }

  const term = query.trim();
  const chapters = useMemo(() => searchSurahs(term), [term]);
  const verses = useMemo(() => {
    if (term.length < 2) return [];
    const direct = parseReference(term);
    return direct ? [direct] : searchAyahs(term, { limit: limit + 1 });
  }, [term, limit]);
  const matchingChapters = chapters.slice(0, limit);
  const matchingVerses = verses.slice(0, limit);
  const resultCount = matchingChapters.length + matchingVerses.length;
  function enter() {
    const selectedIndex = Math.max(0, focused);
    if (selectedIndex < matchingChapters.length) chooseSurah(matchingChapters[selectedIndex]);
    else if (selectedIndex < resultCount) openVerse(matchingVerses[selectedIndex - matchingChapters.length]);
  }

  function more() { setLimit(n => n + 16); }

  // Keep the search field focused while navigating the results with up and down.
  const arrows: TextInputProps['onKeyPress'] = ev => {
    if (Platform.OS !== 'web' || !resultCount) return;
    const pressed = ev.nativeEvent.key;
    if (pressed !== 'ArrowDown' && pressed !== 'ArrowUp') return;
    ev.preventDefault();
    const next = Math.max(0, Math.min(resultCount - 1, focused + (pressed === 'ArrowDown' ? 1 : -1)));
    setFocused(next);
    const item = document.querySelector('[data-testid="learn-search-' + next + '"]');
    item?.scrollIntoView({ block: 'nearest' });
  };

  function closeOrBack() {
    if (surah) { setSurah(undefined); top(); }
    else onClose();
  }

  const moreButton = <Action label={t('عرض المزيد', 'Show more')} onPress={more} tone="soft" />;
  return (
    <Sheet title={surah ? surahName(surah.id, lang) : t('اختر وردك', 'Choose a passage')}
      onClose={onClose} onBack={closeOrBack} scrollRef={scrollRef} width={680}>
      {surah ? (
        <RangeForm key={surah.id} surah={surah} initial={book.position.passage}
          onBack={closeOrBack} onSelect={p => onChoose(atStart(p))} />
      ) : (
        <>
          <Row gap={5}>
            {([
              ['search', t('البحث', 'Search'), Search],
              ['index', t('الفهرس', 'Index'), LibraryBig],
              ['saved', t('دفتري', 'Saved'), Bookmark],
            ] as const).map(([key, label, icon]) => (
              <Action key={key} icon={icon} label={label} compact fill checked={key === tab}
                tone={key === tab ? 'selected' : 'soft'} onPress={() => { setTab(key); top(); }} />
            ))}
          </Row>
          {tab === 'search' && (
            <>
              <Field label={t('سورة أو آية', 'Surah or ayah')} value={query}
                placeholder={t('مثال البقرة، آية الكرسي، ٢:٢٥٥', 'Al-Baqara, Ayat al-Kursi, 2:255')}
                onChangeText={q => { setQuery(q); setLimit(12); setFocused(-1); }}
                returnKeyType="search" onSubmitEditing={enter} autoCorrect={false}
                autoFocus={Platform.OS === 'web'} onKeyPress={arrows} />
              {!term && <Row gap={6}>
                {[28, 29, 30].map(juz => (
                  <Action key={juz} label={t('الجزء ', 'Juz ') + n(juz)} compact fill
                    tone={book.position.passage.kind === 'juz' && current.juz === juz ? 'selected' : 'soft'}
                    onPress={() => onChoose(atStart({ kind: 'juz', juz }))} />
                ))}
              </Row>}
              {!term && assigned && (
                <Action icon={ClipboardList} label={t('ورد الحلقة', 'Assigned lesson') + ' · ' + passageName(assigned, lang)}
                  tone="soft" onPress={() => onChoose(atStart(assigned))} />
              )}
              {!term && (['assignment', 'review'] as const).map(kind => {
                const task = homework?.[kind];
                if (!validAssignment(task)) return null;
                const p = assignedRange(task);
                if (assigned && passageId(assigned) === passageId(p)) return null;
                const label = kind === 'assignment' ? t('حفظ الحلقة', 'Memorization') : t('مراجعة الحلقة', 'Revision');
                return <Action key={kind} icon={ClipboardList} label={label + ' · ' + passageName(p, lang)}
                  tone="soft" onPress={() => onChoose(atStart(p))} />;
              })}
              {matchingChapters.length > 0 && (
                <View style={styles.list}>
                  <SmallTitle>{t('السور', 'Surahs')}</SmallTitle>
                  {matchingChapters.map((s, idx) => (
                    <ListEntry key={s.id} number={s.id} title={surahName(s.id, lang)}
                      subtitle={t('صفحة ' + n(s.page) + ' · عدد الآيات ' + n(s.ayahCount),
                        'Page ' + s.page + ' · ' + s.ayahCount + ' ayahs')}
                      onPress={() => chooseSurah(s)} active={focused === idx} testID={'learn-search-' + idx}
                      accent={current.surah === s.id} />
                  ))}
                </View>
              )}
              {matchingVerses.length > 0 && (
                <View style={styles.list}>
                  <SmallTitle>{t('الآيات', 'Ayahs')}</SmallTitle>
                  {matchingVerses.map((a, idx) => (
                    <ListEntry key={a.key} title={ayahName(a, lang)} verse={a}
                      onPress={() => openVerse(a)} active={focused === matchingChapters.length + idx}
                      testID={'learn-search-' + (matchingChapters.length + idx)} accent={current.key === a.key} />
                  ))}
                </View>
              )}
              {!resultCount && (
                <AlertNote warning>{t('لم نجد نتيجة. جرّب اسم السورة أو كلمة من الآية.', 'No results. Try a surah name or an Arabic word from the ayah.')}</AlertNote>
              )}
              {(chapters.length > limit || verses.length > limit) && moreButton}
            </>
          )}
          {tab === 'index' && <IndexForm position={book.position} onSelect={p => onChoose(atStart(p))} />}
          {tab === 'saved' && (
            <>
              <Row gap={5} wrap>
                {([
                  ['bookmarks', t('علاماتي', 'Bookmarks'), Bookmark],
                  ['difficult', t('للمراجعة', 'Review'), BookOpen],
                  ['mastered', t('متقنة', 'Mastered'), Check],
                  ['boards', t('السبورات', 'Boards'), Highlighter],
                ] as const).map(([key, label, icon]) => (
                  <Action key={key} icon={icon} label={label + ' · ' + n(book[key].length)}
                    compact checked={key === saved} tone={key === saved ? 'selected' : 'plain'}
                    onPress={() => { setSaved(key); setMarkFilter(''); top(); }} />
                ))}
              </Row>
              {book[saved].length > 8 && (
                <Field label={saved === 'boards' ? t('سورة التدريب أو رقم الآية', 'Practice surah or reference')
                  : t('اسم السورة أو رقم الآية', 'Surah name or reference')} value={markFilter}
                  placeholder={t('مثال الملك أو ٦٧:٣', 'Al-Mulk or 67:3')} autoCorrect={false}
                  returnKeyType="go" onSubmitEditing={() => { if (marks.length) openSaved(marks[0]); }}
                  onChangeText={value => { setMarkFilter(value); setLimit(12); }} />
              )}
              {!marks.length && (
                <Label ink={color.muted} center style={{ paddingVertical: 14 }}>
                  {markFilter ? t('لم نجد آية محفوظة. جرّب اسم السورة أو رقمًا مثل ٦٧:٣.', 'No saved ayah matches. Try a surah name or a reference like 67:3.')
                    : saved === 'bookmarks' ? t('ضع علامة على آية من المصحف لتجدها هنا.', 'Bookmark an ayah in the reader to find it here.')
                      : saved === 'boards' ? t('اكتب في السبورة وستجد كتابتك هنا.', 'Your writing will appear here once you use the board.')
                        : saved === 'mastered' ? t('ستجد هنا الآيات التي أتقنتها.', 'Ayahs you master will appear here.')
                          : t('ستجد هنا الآيات التي تحتاج لمراجعتها.', 'Ayahs to practise again will appear here.')}
                </Label>
              )}
              {marks.slice(0, limit).map(a => {
                const open = () => openSaved(a);
                if (saved !== 'boards') return <ListEntry key={a.key} title={ayahName(a, lang)} verse={a} onPress={open}
                  subtitle={t('صفحة ', 'Page ') + n(a.page)} accent={a.key === current.key} />;
                const storageKey = boardKey(studentId, a);
                return <SavedBoardEntry key={storageKey} storageKey={storageKey} verse={a} onPress={open} />;
              })}
              {marks.length > limit && moreButton}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function SavedBoardEntry({ storageKey, verse, onPress }: {
  storageKey: string; verse: Ayah; onPress: () => void;
}) {
  const { lang } = useUI();
  // Read just the visible rows, including pending local saves. Keep only the inserted key.
  const { value } = useDocument(storageKey, raw => restoreBoard(raw, verse).art.ayah);
  const { board, paper, preview } = useBoardReferences(verse, value);
  return <ListEntry title={paper ? board : ayahName(verse, lang)} subtitle={paper} verse={preview} onPress={onPress} />;
}

function RangeForm({ surah, initial, onSelect, onBack }: {
  surah: Surah; initial: Passage; onSelect: (selection: Passage) => void; onBack: () => void;
}) {
  const { ar, t, n } = useUI();
  const same = initial.kind === 'range' && initial.surah === surah.id;
  const [from, setFrom] = useState(() => n(same ? initial.from : 1));
  const [to, setTo] = useState(() => n(same ? initial.to : surah.ayahCount));
  const toRef = useRef<TextInput>(null);
  const start = parseNumber(from) ?? 0;
  const end = parseNumber(to) ?? 0;
  const valid = start > 0 && start <= end && end <= surah.ayahCount;
  const all = start === 1 && end === surah.ayahCount;
  const sections = surahSections(surah.id);
  function open() {
    if (valid) onSelect({ kind: 'range', surah: surah.id, from: start, to: end });
  }
  const fieldProps = {
    keyboardType: 'number-pad' as const, maxLength: 3, selectTextOnFocus: true,
  };
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}>
        <Action icon={ar ? ArrowRight : ArrowLeft} label={t('كل السور', 'All surahs')}
          onPress={onBack} tone="quiet" compact />
        <Label ink={color.muted}>{t('عدد الآيات ' + n(surah.ayahCount), surah.ayahCount + ' ayahs')}</Label>
      </Row>
      <SmallTitle>{t('الآيات التي ستراجعها', 'Ayahs to study')}</SmallTitle>
      <Row>
        <Field {...fieldProps} value={from} onChangeText={setFrom} label={t('من الآية', 'From ayah')}
          returnKeyType="next" onSubmitEditing={() => toRef.current?.focus()} />
        <Field {...fieldProps} value={to} onChangeText={setTo} label={t('إلى الآية', 'To ayah')}
          inputRef={toRef} returnKeyType="go" onSubmitEditing={open} />
      </Row>
      {!valid && <AlertNote>{t(
        'اختر الآيات بالترتيب من ١ إلى ' + n(surah.ayahCount) + '.',
        'Choose ayahs in order from 1 to ' + surah.ayahCount + '.',
      )}</AlertNote>}
      <Action label={all ? t('فتح السورة كاملة', 'Open full surah') : t('فتح الآيات', 'Open selected ayahs')}
        icon={BookOpen} tone="primary" onPress={open} disabled={!valid} />
      {!all && <Action label={t('فتح السورة كاملة', 'Open full surah')}
        onPress={() => onSelect({ kind: 'range', surah: surah.id, from: 1, to: surah.ayahCount })} />}
      <Line />
      <SmallTitle>{sections.length === 4
        ? t('افتح ربعًا من السورة', 'Open a quarter of this surah')
        : t('افتح آية واحدة', 'Open one ayah')}</SmallTitle>
      <Row wrap gap={8} style={{ alignItems: 'stretch' }}>
        {sections.map((section, i) => {
          const title = sections.length === 4
            ? t(['الربع الأول', 'الربع الثاني', 'الربع الثالث', 'الربع الرابع'][i], 'Quarter ' + (i + 1))
            : t('الآية ', 'Ayah ') + n(section.from);
          const range = section.from === section.to ? t('الآية ', 'Ayah ') + n(section.from)
            : t('من ' + n(section.from) + ' إلى ' + n(section.to), 'Ayahs ' + section.from + '–' + section.to);
          const chosen = section.from === start && section.to === end;
          return (
            <Pressable key={i} accessibilityRole="button"
              accessibilityLabel={Platform.OS === 'web' ? undefined : title + (sections.length === 4 ? ' · ' + range : '')}
              onPress={() => onSelect({ kind: 'range', ...section })}
              style={({ pressed }) => [
                styles.section, sections.length === 3 && { flexBasis: '28%' },
                chosen && styles.active, pressed && { opacity: 0.7 },
              ]}>
              <Label center weight="bold" size={15} ink={color.forest}>{title}</Label>
              {sections.length === 4 && <Label center size={14} ink={color.muted}>{range}</Label>}
            </Pressable>
          );
        })}
      </Row>
    </>
  );
}

function IndexForm({ position, onSelect }: {
  position: ReadingPosition; onSelect: (p: Passage) => void;
}) {
  const { lang, t, n } = useUI();
  const a = getAyahByKey(position.key)!;
  const [page, setPage] = useState(() => n(a.page));
  const value = parseNumber(page) ?? 0;
  const first = getPage(value)[0];
  function open() { if (first) onSelect({ kind: 'page', page: value }); }
  return (
    <>
      <Row style={{ alignItems: 'flex-end' }}>
        <Field label={t('رقم الصفحة من ١ إلى ٦٠٤', 'Page number from 1 to 604')} value={page}
          onChangeText={setPage} selectTextOnFocus keyboardType="number-pad"
          maxLength={3} returnKeyType="go" onSubmitEditing={open} />
        <Action icon={FileText} label={t('فتح', 'Open')} onPress={open} tone="primary" disabled={!first} />
      </Row>
      {first ? <Label size={14} ink={color.muted}>{t('بداية الصفحة', 'Starts at') + ' · ' + ayahName(first, lang)}</Label>
        : <AlertNote>{t('اختر صفحة من ١ إلى ٦٠٤.', 'Enter a page from 1 to 604.')}</AlertNote>}
      <Line />
      <SmallTitle>{t('أجزاء القرآن', 'Juz index')}</SmallTitle>
      {Array.from({ length: 30 }, (_, i) => {
        const start = getJuz(i + 1)[0];
        return (
          <ListEntry key={i} title={t('الجزء ', 'Juz ') + n(i + 1)} subtitle={ayahName(start, lang)}
            accent={a.juz === i + 1} onPress={() => onSelect({ kind: 'juz', juz: i + 1 })} />
        );
      })}
    </>
  );
}

function ListEntry({ number, title, subtitle, verse, onPress, active, accent, testID }: {
  number?: number; title: string; subtitle?: string; verse?: Ayah; onPress: () => void;
  active?: boolean; accent?: boolean; testID?: string;
}) {
  const { ar, row, lang } = useUI();
  const [focus, setFocus] = useState(false);
  const Arrow = ar ? ChevronLeft : ChevronRight;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={Platform.OS === 'web' ? undefined :
      (number ? numberText(number, lang) + ' · ' : '') + title + (subtitle ? ' · ' + subtitle : '') + (verse ? ' · ' + verse.text : '')}
      onPress={onPress} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onHoverIn={() => setFocus(true)} onHoverOut={() => setFocus(false)} testID={testID}
      style={({ pressed }) => [
        styles.result, { flexDirection: row }, accent && { backgroundColor: color.faint },
        (focus || active) && styles.active, pressed && { opacity: 0.7 },
      ]}>
      {number && <View style={styles.badge}>
        <Label size={14} center ink={color.forest} weight="medium">{numberText(number, lang)}</Label>
      </View>}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Label weight="medium" ink={color.forest}>{title}</Label>
        {subtitle && <Label size={13} ink={color.muted}>{subtitle}</Label>}
        {verse && <Text accessibilityLanguage="ar" {...(Platform.OS === 'web' ? { lang: 'ar' } : {})}
          style={styles.preview} numberOfLines={2}>{verse.text}</Text>}
      </View>
      {accent && <Check size={17} color={color.action} />}
      <Arrow size={18} color={color.muted} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  section: {
    flexBasis: '45%', flexGrow: 1, minHeight: 48, gap: 2, paddingHorizontal: 6, paddingVertical: 10,
    justifyContent: 'center', alignItems: 'center', borderRadius: 14, borderWidth: 1,
    borderColor: color.line, backgroundColor: color.faint,
  },
  list: { gap: 3 },
  result: {
    gap: 10, minHeight: 52, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7,
    borderRadius: 12, borderWidth: 1, borderColor: 'transparent', borderBottomColor: color.line,
  },
  badge: {
    width: 38, height: 38, backgroundColor: color.faint, borderWidth: 1, borderColor: color.line,
    borderRadius: 19, alignItems: 'center', justifyContent: 'center',
  },
  active: { backgroundColor: color.mint, borderColor: color.action, borderBottomColor: color.action },
  preview: { fontFamily: 'AwtadQuran', fontSize: 20, color: color.ink, lineHeight: 39, textAlign: 'right', writingDirection: 'rtl' },
}));
