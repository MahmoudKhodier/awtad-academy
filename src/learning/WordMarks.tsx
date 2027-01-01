import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, CheckCheck, Eraser, Highlighter, type LucideIcon } from 'lucide-react-native';
import type { Ayah } from '../../packages/quran';
import { ayahName } from './study';
import { collectMarks, markAyah, markWord, spokenWords, type AyahMarks } from './marks';
import { Action, color, Label, Line, Row, Sheet, SmallTitle, useUI, Verse } from './ui';
import type { LearningMark, MarkStatus, Notebook } from './types';
import type { Edit } from './useDocument';
import { themed, pick } from '../ui/palette';

const paint = themed(() => ({
  practice: { backgroundColor: pick('#FDE6DA','#4B2A1E'), color: pick('#8B3521','#FFB49C') },
  mastered: { backgroundColor: pick('#DFF3E8','#17392E'), color: pick('#0E5944','#8FE3C4') },
}));

export function ColoredText({ ayah, marks, inPassage }: { ayah: Ayah; marks?: AyahMarks; inPassage?: boolean }) {
  if (!marks) return <>{ayah.text}</>;
  // On a page, use ink for a whole ayah and reserve highlighting for specific words.
  const whole = marks.whole && (inPassage ? { color: paint[marks.whole].color } : paint[marks.whole]);
  if (marks.words.size === 0) return <Text style={whole}>{ayah.text}</Text>;
  const list = spokenWords(ayah);
  return (
    <>
      {list.map((item, idx) => {
        const status = item.number && marks.words.get(item.number);
        return (
          <Text key={idx} style={status ? paint[status] : whole}>
            {item.text}{idx + 1 < list.length ? ' ' : ''}
          </Text>
        );
      })}
    </>
  );
}

export function MarkLegend({ compact = false }: { compact?: boolean }) {
  const { t } = useUI();
  return (
    <Row wrap gap={compact ? 7 : 12}>
      {(['practice', 'mastered'] as const).map(status => (
        <Row key={status} gap={compact ? 3 : 5}>
          {status === 'mastered'
            ? <Check size={16} strokeWidth={3} color={paint.mastered.color} />
            : <View style={[styles.dot, { backgroundColor: paint.practice.backgroundColor, borderColor: paint.practice.color }]} />}
          <Label size={13} weight="medium" ink={paint[status].color}>
            {status === 'practice' ? t('للمراجعة', 'Practise') : t(compact ? 'متقنة' : 'تمّ إتقانها', 'Mastered')}
          </Label>
        </Row>
      ))}
    </Row>
  );
}

export function MarkSheet({ ayah, book, edit, teacher, onClose }: {
  ayah: Ayah; book: Notebook; edit: Edit<Notebook>; teacher: readonly LearningMark[]; onClose: () => void;
}) {
  const { t, n, lang } = useUI();
  const [action, setAction] = useState<MarkStatus | 'erase'>('practice');
  const wordList = useMemo(() => spokenWords(ayah), [ayah]);
  const mine = collectMarks(book).get(ayah.key);
  const given = teacher.filter(m => m.surah === ayah.surah && m.ayah === ayah.ayah);
  const teacherGroup = collectMarks({ mastered: [], difficult: [], words: [] }, given).get(ayah.key);

  const actions: { id: MarkStatus | 'erase'; label: string; icon: LucideIcon }[] = [
    { id: 'practice', label: t('للمراجعة', 'Practise'), icon: Highlighter },
    { id: 'mastered', label: t('أتقنتها', 'Mastered'), icon: CheckCheck },
    { id: 'erase', label: t('إزالة', 'Erase'), icon: Eraser },
  ];

  function describe(value?: MarkStatus) {
    return value === 'mastered' ? t('متقنة', 'Mastered')
      : value === 'practice' ? t('تحتاج مراجعة', 'Needs practice') : t('دون لون', 'No mark');
  }

  function change(word?: number) {
    const status = action === 'erase' ? undefined : action;
    edit(v => word ? markWord(v, ayah, word, status) : markAyah(v, ayah.key, status));
  }

  return (
    <Sheet title={t('تحديد مواضع المراجعة', 'Mark practice words')} subheading={ayahName(ayah, lang)}
      onClose={onClose} footer={<Action label={t('العودة للمصحف', 'Back to reader')} tone="primary" onPress={onClose} />}>
      {teacherGroup && (
        <>
          <SmallTitle>{t('تحديد المعلم', 'Teacher marks')}</SmallTitle>
          <Verse size={24}><ColoredText ayah={ayah} marks={teacherGroup} /></Verse>
          <MarkLegend />
          <Line />
        </>
      )}
      <SmallTitle>{t('اختر لونًا ثم المس الكلمات', 'Choose a mark, then tap the words')}</SmallTitle>
      <Row wrap gap={6}>
        {actions.map(({ id, label, icon }) => (
          <Action key={id} label={label} icon={icon} compact checked={action === id}
            tone={action !== id ? 'plain' : id === 'practice' ? 'warn' : 'selected'}
            onPress={() => setAction(id)} />
        ))}
      </Row>
      <View style={styles.words}>
        {wordList.map(({ text, number }, idx) => {
          if (!number) return <Verse size={23} key={idx}>{text}</Verse>;
          const status = mine?.words.get(number);
          return (
            <Pressable key={idx} onPress={() => change(number)} accessibilityRole="button"
              accessibilityLabel={n(number) + ' · ' + text + ' · ' + describe(status)}
              style={({ pressed }) => [
                styles.token, status && { backgroundColor: paint[status].backgroundColor, borderColor: paint[status].color },
                pressed && { opacity: 0.6 },
              ]}>
              <Verse size={24} center ink={status && paint[status].color}>{text}</Verse>
            </Pressable>
          );
        })}
      </View>
      <MarkLegend />
      <Line />
      <Row wrap style={{ justifyContent: 'space-between' }}>
        <Label weight="medium" live>{t('الآية كاملة', 'Whole ayah') + ' · ' + describe(mine?.whole)}</Label>
        <Action onPress={() => change()} label={t('طبّق على الآية', 'Apply to ayah')} compact />
      </Row>
      {teacherGroup && <Label size={13} ink={color.muted}>{t(
        'ألوانك محفوظة في دفترك. يظهر تحديد المعلم في المصحف عند اختيار الكلمة نفسها.',
        'Your marks stay in your notebook. If you both mark the same word, the reader shows the teacher’s mark.',
      )}</Label>}
    </Sheet>
  );
}

const styles = themed(() => StyleSheet.create({
  dot: { width: 13, height: 13, borderWidth: 1, borderRadius: 4 },
  words: { flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingVertical: 4 },
  token: {
    minWidth: 44, minHeight: 50, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderRadius: 10, borderColor: color.line, backgroundColor: color.paper,
  },
}));
