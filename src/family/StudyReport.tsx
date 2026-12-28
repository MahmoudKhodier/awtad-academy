import React, { useState } from 'react'
import { Linking, Platform } from 'react-native'
import { BookOpen, Repeat2 } from 'lucide-react-native'
import { quranSource } from '../../packages/quran'
import { fullDate, timeLabel } from '../core/time'
import { footballKeys, detailedKeys, workKeys, workNames, lessonReport, quranKeys, scoreNames } from '../core/assessment'
import type { Evaluation, Lesson } from '../core/types'
import { ColoredText } from '../learning/WordMarks'
import { Verse } from '../learning/ui'
import { Button, Card, Line, NoticeBox, Row, Section, Stack, Tag, Txt, c, useLayout } from '../ui'
import { attendance, display, lessonName, passageTitle, score, verseRange, type FamilyProps } from './model'
import { markedVerses } from './studyData'

type Props = { p: FamilyProps; report: Evaluation }

function Source() {
  const { t } = useLayout()
  const [error, setError] = useState(false)
  const url = 'https://tanzil.net/'
  const link = Platform.OS === 'web'
    ? { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
    : { onPress: () => { setError(false); void Linking.openURL(url).catch(() => setError(true)) } }
  return <Stack gap={4}>
    <Txt accessibilityRole="link" {...link} color={c.primary} align="center" size={14}
      style={{ textDecorationLine: 'underline', paddingVertical: 10 }}>
      {t('النص القرآني من مشروع تنزيل', 'Quran text by ' + quranSource.name) + ' · tanzil.net'}
    </Txt>
    {error && <NoticeBox tone="error" text={t('تعذّر فتح مصدر النص.', 'Could not open the text source.')} />}
  </Stack>
}

export function Recitation({ p, report, compact = false }: Props & { compact?: boolean }) {
  const { t, lang } = p
  const [extra, setExtra] = useState(0)
  if (!report.marks?.length || p.data.lessons.find(l => l.id === report.lessonId)?.activity === 'football') return null
  const { verses, incomplete } = markedVerses(report)
  // Show a marked word next to the notes, keeping the reading actions close on phones.
  if (compact) verses.sort((a, b) => Number(!!b.marks.words.size) - Number(!!a.marks.words.size))
  const limit = extra + (compact && (report.assignment || report.review) ? 1 : 4)
  const status = { practice: t('يحتاج إلى تدريب', 'Needs practice'), mastered: t('متقن', 'Mastered') }
  return <Card gap={12}>
    <Section title={t('علامات المعلّم على التلاوة', 'Recitation feedback')} />
    {verses.slice(0, limit).map(({ verse, marks }, i) => {
      const position = { surah: verse.surah, from: verse.ayah, to: verse.ayah }
      return <React.Fragment key={verse.key}>
        {i > 0 && <Line />}
        <Stack gap={6}>
          <Txt weight="bold" color={c.forest}>{passageTitle(position, lang) + ' · ' + verseRange(position, t)}</Txt>
          <Verse size={23}><ColoredText ayah={verse} marks={marks} /></Verse>
          <Row wrap gap={6}>
            {marks.whole && <Tag tone={marks.whole === 'practice' ? 'amber' : 'green'}
              label={t('الآية كاملة', 'Whole verse') + ' · ' + status[marks.whole]} />}
            {Array.from(marks.words, ([word, mark]) => <Tag key={word} tone={mark === 'practice' ? 'amber' : 'green'}
              label={t('الكلمة ', 'Word ') + word + ' · ' + status[mark]} />)}
          </Row>
        </Stack>
      </React.Fragment>
    })}
    {incomplete && <NoticeBox text={t('تعذّر تحديد بعض المواضع. اسأل المعلّم عنها.', 'Some marks could not be located. Ask your teacher about them.')} />}
    {verses.length > limit && <Button variant="outline" label={t('عرض المزيد من الآيات', 'Show more verses')} onPress={() => setExtra(n => n + 4)} />}
    {verses.length > 0 && <Source />}
  </Card>
}

export function ReportDetail({ p, report, lesson, teacher }: Props & { lesson: Lesson; teacher: string }) {
  const { t, lang, student } = p
  const football = lesson.activity === 'football'
  const grade = score(lessonReport(report, lesson))
  const tone = report.attendance === 'present' ? 'green' : report.attendance === 'absent' ? 'red' : 'amber'
  const labels = { ...scoreNames(t), behavior: t('السلوك', 'Behaviour') }
  const grades = football
    ? footballKeys.map(key => [labels[key], report.football?.[key]] as const)
    : report.quran ? detailedKeys.map(key => [labels[key], report.quran?.[key]] as const)
    : quranKeys.map(key => [labels[key], report[key]] as const)
  return <Card gap={12} testID="lesson-report">
    <Section title={display(student, lang)} subtitle={fullDate(lesson.date, lang) + ' · ' + timeLabel(lesson.time, lang)}
      action={<Tag label={attendance(report, t)} tone={tone} />} />
    <Txt size={15} color={c.muted}>{lessonName(lesson, lang) + ' · ' + teacher}</Txt>
    {grade === undefined ? <Txt weight="medium">{football ? t('لا توجد درجات لهذا التمرين.', 'No scores for this training session.') :
      t('لا توجد درجات لهذه الحلقة.', 'No grade for this lesson.')}</Txt>
      : <Stack gap={10} style={{ padding: 14, borderRadius: 16, backgroundColor: c.pale }}>
        <Row wrap style={{ justifyContent: 'space-between' }}>
          <Txt color={c.forest} weight="bold">{football ? t('تقييم التمرين', 'Training score') : t('تقييم الحلقة', 'Lesson grade')}</Txt>
          <Txt color={c.forest} weight="bold" size={26}>{grade + '%'}</Txt>
        </Row>
        <Line />
        <Row wrap gap={10} style={{ alignItems: 'flex-start' }}>
          {grades.map(([label, value]) => <Stack key={label} gap={1} style={{ flexBasis: '45%', flexGrow: 1 }}>
            <Txt size={14} color={c.muted}>{label}</Txt>
            <Txt weight="bold" style={{ writingDirection: 'ltr' }}>{value === undefined ? t('لم يُقيَّم', 'Not assessed') : value + ' / 10'}</Txt>
          </Stack>)}
        </Row>
        {!football && (report.quran || report.schoolPercent !== undefined) && <Txt size={14} color={c.muted}>
          {report.schoolPercent !== undefined ? t('النسبة كما سجّلتها الأكاديمية.', 'Percentage recorded by the academy.') :
            t('النسبة هي متوسط البنود التي قيّمها المعلّم فقط.', 'Only assessed items count towards the grade.')}
        </Txt>}
      </Stack>}
    {!football && report.work && <Stack gap={8}>
      {workKeys.map(key => report.work?.[key] && <Stack key={key} gap={2}>
        <Txt weight="bold">{workNames(t)[key]}</Txt><Txt natural selectable>{report.work[key]}</Txt>
      </Stack>)}
    </Stack>}
    {!!report.notes.trim() && <Stack gap={4}>
      <Txt heading weight="bold">{football ? t('ملاحظات المدرب', 'Coach feedback') : t('ملاحظات المعلّم', 'Teacher’s notes')}</Txt>
      <Txt natural selectable>{report.notes}</Txt>
    </Stack>}
  </Card>
}

export function Assignments({ p, report, embedded = false }: Props & { embedded?: boolean }) {
  const { lang, t, go } = p
  if ((!report.assignment && !report.review) || p.data.lessons.find(l => l.id === report.lessonId)?.activity === 'football') return null
  const Container = embedded ? Stack : Card
  return <Container gap={12}>
    <Section title={t('ورد الحلقة القادمة', 'For the next lesson')} />
    {(['assignment', 'review'] as const).map(sub => {
      const passage = report[sub]
      if (!passage) return null
      const review = sub === 'review'
      const label = review ? t('افتح آيات المراجعة', 'Open review') : t('افتح آيات الحفظ', 'Open assignment')
      return <Stack key={sub} gap={8}>
        {review && !!report.assignment && <Line />}
        <Stack gap={2}>
          <Txt size={14} color={c.primary} weight="medium">{review ? t('مراجعة', 'Review') : t('حفظ', 'Memorize')}</Txt>
          <Txt weight="bold" size={18}>{passageTitle(passage, lang)}</Txt>
          <Txt size={14} color={c.muted}>{verseRange(passage, t)}</Txt>
        </Stack>
        <Button icon={review ? Repeat2 : BookOpen} label={label} variant={review && report.assignment ? 'soft' : 'primary'}
          onPress={() => go('learning', { id: report.id, sub })} />
      </Stack>
    })}
  </Container>
}
