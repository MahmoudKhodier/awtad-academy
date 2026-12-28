import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BookOpen, GraduationCap, NotebookPen } from 'lucide-react-native';
import { getAyah, spokenWords, type Ayah } from '../../packages/quran';
import { fullDate } from '../core/time';
import { markProgress, ownMarks } from './marks';
import { ayahName } from './study';
import type { LearningMark, LearningScreenProps, MarkStatus, Notebook } from './types';
import { Action, Card, color, Label, Row, Sheet, Verse, useUI } from './ui';

export function MarkProgress({ history, teacher, book, onOpen, onClose }: {
  history?: LearningScreenProps['markHistory']; teacher: readonly LearningMark[]; book: Notebook;
  onOpen: (verse: Ayah) => void; onClose: () => void;
}) {
  const { t, n, lang } = useUI();
  const [official, setOfficial] = useState(true);
  const [status, setStatus] = useState<MarkStatus>();
  const [limit, setLimit] = useState(8);
  const stats = useMemo(() => markProgress(official ? history ?? [{ date: '', marks: teacher }] :
    [{ date: '', marks: ownMarks(book) }]), [official, history, teacher, book]);
  const all = stats.mastered.length + stats.practice.length;
  const selected = status ?? (stats.practice.length || !all ? 'practice' : 'mastered');
  const rows = stats[selected];
  const switchSource = (value: boolean) => { setOfficial(value); setStatus(undefined); setLimit(8); };
  return <Sheet title={t('ملخص التطور', 'Progress summary')} onClose={onClose}>
    <Row wrap gap={6}>
      <Action icon={GraduationCap} label={t('علامات المعلّم', 'Teacher marks')} compact fill
        tone={official ? 'selected' : 'plain'} checked={official} onPress={() => switchSource(true)} />
      <Action icon={NotebookPen} label={t('تدريبي', 'My practice')} compact fill
        tone={!official ? 'selected' : 'plain'} checked={!official} onPress={() => switchSource(false)} />
    </Row>
    <Label size={14} ink={color.muted}>{official
      ? t('آخر تقييم منشور لكل موضع. علامة الكلمة تخصّ الكلمة وحدها.', 'Latest published mark per location. A word mark applies to that word only.')
      : t('تدريبك على هذا الجهاز مستقل عن تقييم المعلّم.', 'Practice on this device is separate from your teacher’s marks.')}</Label>
    {!all ? <Card><Label ink={color.muted}>{official ? t('لا توجد علامات منشورة بعد.', 'No marks have been published yet.') :
      t('حدّد كلمة أو آية في المصحف لتجدها هنا.', 'Mark a word or an ayah in the reader to find it here.')}</Label></Card> :
      <>
        <Card style={{ gap: 9, backgroundColor: color.faint }}>
          <Label weight="bold" size={19} ink={color.forest}>{t('مواضع متقنة', 'Mastered locations') + ' · ' + n(stats.mastered.length) + ' / ' + n(all)}</Label>
          <Row gap={0} style={{ height: 10, backgroundColor: color.line, overflow: 'hidden', borderRadius: 7 }}>
            <View style={{ height: 10, width: `${stats.mastered.length * 100 / all}%`, backgroundColor: color.action }} />
          </Row>
          {official && stats.resolved > 0 && <Label size={14} ink={color.action}>
            {t('انتقل من المراجعة إلى الإتقان', 'Improved from practice to mastery') + ' · ' + n(stats.resolved)}
          </Label>}
        </Card>
        <Row wrap gap={6}>
          {(['practice', 'mastered'] as const).map(item => <Action compact key={item}
            label={(item === 'practice' ? t('للمراجعة', 'Practise') : t('تم إتقانه', 'Mastered')) + ' · ' + n(stats[item].length)}
            checked={selected === item} tone={selected === item ? 'selected' : 'plain'}
            onPress={() => { setStatus(item); setLimit(8); }} />)}
        </Row>
        {!rows.length && <Label ink={color.muted}>{selected === 'practice' ? t('لا توجد مواضع معلّقة.', 'No outstanding marks.') :
          t('لا توجد مواضع متقنة بعد.', 'No mastered items yet.')}</Label>}
        {rows.slice(0, limit).map(mark => {
          const verse = getAyah(mark.surah, mark.ayah)!;
          const word = mark.word && spokenWords(verse).find(w => w.number === mark.word);
          const label = ayahName(verse, lang) + (mark.word ? t(' · كلمة ', ' · Word ') + n(mark.word) : '');
          return <Card key={verse.key + '-' + mark.word} style={{ gap: 7 }}>
            <Row wrap style={{ justifyContent: 'space-between' }}>
              <Label weight="medium">{label}</Label>
              {!!mark.date && <Label size={13} ink={color.muted}>{fullDate(mark.date, lang)}</Label>}
            </Row>
            {word ? <Verse size={25} ink={mark.status === 'practice' ? color.red : color.action}>{word.text}</Verse> :
              <Label size={14} ink={color.muted}>{t('الآية كاملة', 'Whole ayah')}</Label>}
            <Action icon={BookOpen} compact tone="soft" label={t('افتح في المصحف', 'Open in reader')}
              accessibilityLabel={t('افتح في المصحف', 'Open in reader') + ' · ' + label}
              onPress={() => onOpen(verse)} />
          </Card>;
        })}
        {limit < rows.length && <Action label={t('عرض المزيد', 'Show more')} onPress={() => setLimit(v => v + 8)} />}
      </>}
  </Sheet>;
}
