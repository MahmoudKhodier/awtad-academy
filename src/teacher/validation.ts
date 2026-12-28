import { lessonStart } from '../core/lessonTime'
import { getAyah, spokenWordCount } from '../../packages/quran'
import type { Activity, Attendance, Evaluation, Lesson, LessonWork, Passage, T } from '../core/types'
import { attended, detailedKeys, footballKeys, sameRubric, scoreNames, workKeys, noQuranScores, quranKeys, type LessonReport, type ScoreKey } from '../core/assessment'

export function digits(text: string) {
  return text.trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
}

export function validDate(text: string) {
  const value = digits(text)
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

export function validTime(text: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(digits(text))
}

// Match the server allowlist against the complete authority, before any path/query.
export function safeMeeting(url: string) {
  return url.length <= 2048 && !/[\s\\\x00-\x1f\x7f\u202a-\u202e]/.test(url) &&
    /^https:\/\/(?:meet\.google\.com|teams\.(?:microsoft|live)\.com|(?:[a-z0-9-]+\.)*zoom\.(?:us|com))(?::443)?(?:[/?#]|$)/i.test(url)
}

export type LessonInput = Pick<Lesson, 'title' | 'titleEn' | 'date' | 'time' | 'studentIds' | 'activity' | 'status'> & {
  duration: string; meetingUrl: string; browserUrl: string; meetingId: string; location: string; note: string
}

export function conflict(form: LessonInput, lessons: Lesson[], editId?: string) {
  if (form.status === 'cancelled') return
  const start = lessonStart({ date: digits(form.date), time: digits(form.time) })
  const end = start + Number(digits(form.duration)) * 60_000
  return lessons.find(l => {
    if (l.id === editId || l.status === 'cancelled') return false
    const other = lessonStart(l)
    return start < other + l.duration * 60_000 && end > other
  })
}

export function lessonError(form: LessonInput, allowedIds: Set<string>, lockedIds: string[], t: T) {
  if (!form.title.trim() && !form.titleEn.trim()) return t('اكتب عنوان الحصة.', 'Enter a lesson title.')
  if (!form.title.trim() && form.titleEn.trim().length > 160)
    return t('اختصر العنوان إلى 160 حرفًا.', 'Shorten the lesson title to 160 characters.')
  if (!validDate(form.date)) return t('أدخل تاريخًا صحيحًا مثل 2026-10-25.', 'Enter a date like 2026-10-25.')
  if (!validTime(form.time)) return t('اكتب الوقت بنظام 24 ساعة، مثل 16:30.', 'Use 24-hour time, such as 16:30.')
  if (form.status !== 'cancelled' && !Number.isFinite(lessonStart({ date: digits(form.date), time: digits(form.time) })))
    return t('هذا الوقت محذوف أو مكرر بسبب تغيير الساعة في القاهرة. اختر وقتًا آخر.', 'The Cairo clock skips or repeats this time. Choose another time.')
  if (!/^\d{1,3}$/.test(digits(form.duration)) || +digits(form.duration) < 1 || +digits(form.duration) > 720)
    return t('اختر مدة بين دقيقة و720 دقيقة.', 'Choose a duration of 1 to 720 minutes.')
  if (!form.studentIds.length || form.studentIds.length > 300)
    return t('اختر من طالب واحد إلى 300 طالب.', 'Choose 1 to 300 students.')
  if (form.studentIds.some(id => !allowedIds.has(id)) || lockedIds.some(id => !form.studentIds.includes(id)))
    return t('راجع قائمة الطلاب. لا يمكن حذف طالب له حضور أو تقييم.', 'Check the roster. Students with attendance or reports must stay.')
  if ([form.meetingUrl, form.browserUrl].some(url => url.trim() && !safeMeeting(url.trim())))
    return t('استخدم رابط HTTPS من Zoom أو Google Meet أو Teams.', 'Use an HTTPS link from Zoom, Google Meet or Teams.')
}

export function lessonRecord(form: LessonInput, teacherId: string, id: string): Lesson {
  return {
    ...form, teacherId, id, title: form.title.trim() || form.titleEn.trim(), titleEn: form.titleEn.trim(),
    date: digits(form.date), time: digits(form.time), duration: Number(digits(form.duration)),
    location: form.location.trim(), meetingUrl: form.meetingUrl.trim(),
    browserUrl: form.browserUrl.trim(), meetingId: form.meetingId.trim(), note: form.note.trim(),
  }
}

export type RangeInput = { surah: number; from: string; to: string }

export function rangeInput(value?: Passage): RangeInput {
  return { surah: value?.surah ?? 1, from: String(value?.from ?? 1), to: String(value?.to ?? 1) }
}

export function readRange(input: RangeInput): Passage | undefined {
  const { surah } = input
  const from = digits(input.from), to = digits(input.to)
  if (/^\d{1,3}$/.test(from) && /^\d{1,3}$/.test(to) && +from <= +to &&
    getAyah(surah, +from) && getAyah(surah, +to)) return { surah, from: +from, to: +to }
}

export type Mark = NonNullable<Evaluation['marks']>[number]
export function validMark(mark: Mark) {
  const ayah = getAyah(mark.surah, mark.ayah)
  return !!ayah && (mark.word === undefined || (Number.isInteger(mark.word) && mark.word >= 1 &&
    mark.word <= spokenWordCount(ayah.text)))
}

export function putMark(marks: Mark[], next: Mark) {
  return [...marks.filter(m => !(m.surah === next.surah && m.ayah === next.ayah && m.word === next.word)), next]
    .sort((a, b) => a.surah - b.surah || a.ayah - b.ayah || (a.word ?? 0) - (b.word ?? 0))
}

type Scores = Partial<Record<ScoreKey, string>>
export type EvaluationInput = {
  football: boolean
  detailed?: boolean; work?: LessonWork; imported?: LessonReport
  attendance: Attendance; marks: Mark[]; scores: Scores; notes: string; assignment?: RangeInput; review?: RangeInput
}

export function evaluationInput(existing?: LessonReport, activity: Activity | undefined = existing?.lessonActivity): EvaluationInput {
  const football = activity === undefined ? !!existing?.football : activity === 'football'
  const scores: Scores = {}
  const form = { football, scores, attendance: existing?.attendance ?? 'present', notes: existing?.notes ?? '' }
  if (football) {
    for (const key of footballKeys) scores[key] = attended(form.attendance) ? String(existing?.football?.[key] ?? '') : ''
    return { ...form, marks: [] }
  }
  // Absences also store four placeholder zeros, even once published. Correcting
  // attendance must require real scores before a grade can reach the family.
  const graded = attended(form.attendance) ? existing : undefined
  if (graded?.quran) {
    for (const key of detailedKeys) scores[key] = String(graded.quran[key] ?? '')
  }
  if (!graded?.quran) for (const key of quranKeys) scores[key] = !graded || (!graded.published && graded[key] === 0)
    ? '' : String(graded[key])
  return { ...form, detailed: !!graded?.quran, work: graded?.work, imported: graded?.schoolPercent !== undefined ? graded : undefined, marks: existing?.marks ?? [],
    assignment: existing?.assignment && rangeInput(existing.assignment),
    review: existing?.review && rangeInput(existing.review) }
}

/** Switching attendance or format keeps the hidden inputs until the teacher confirms a save. */
export function assessmentLoss(input: EvaluationInput, t: T) {
  if (!attended(input.attendance)) {
    if (input.imported || Object.values(input.scores).some(value => value?.trim()) ||
      workKeys.some(key => input.work?.[key]?.trim()))
      return input.football ? t('سيحذف الغياب درجات التمرين.', 'This absence will clear the training scores.') :
        t('سيحذف الغياب الدرجات وما أُنجز في الحلقة.', 'This absence will clear scores and classwork.')
    return
  }
  if (input.football) return
  const hidden: ScoreKey[] = input.detailed ? ['behavior'] : ['commitment', 'manners']
  const labels = scoreNames(t)
  const removed = hidden.filter(key => input.scores[key]?.trim()).map(key => labels[key])
  if (removed.length) return t('سيحذف نوع التقييم المختار درجات ' + removed.join('، ') + '.',
    'The selected format will discard these scores · ' + removed.join(', '))
}

export function readScore(raw: string, football = false) {
  const value = digits(raw).replace(/[٫,]/, '.')
  if (football) return /^(?:[0-9]|10)$/.test(value) ? Number(value) : undefined
  if (/^\d{1,2}(?:\.\d+)?$/.test(value) && Number(value) <= 10) return Number(value)
}

export function evaluationError(input: EvaluationInput, publish: boolean, t: T, alreadyPublished = false) {
  if (attended(input.attendance)) {
    const keys = input.football ? footballKeys : input.detailed ? detailedKeys : quranKeys
    if (input.detailed && !input.football && publish && !detailedKeys.some(key => input.scores[key]?.trim()) &&
      !(input.imported?.quran && !Object.keys(input.imported.quran).length))
      return alreadyPublished ? t('أدخل درجة واحدة على الأقل لنشر التعديلات.', 'Enter at least one score to publish changes.') :
        t('أدخل درجة واحدة على الأقل أو احفظ مسودة.', 'Enter at least one score or save a draft.')
    for (const key of keys) {
      const raw = input.scores[key] ?? ''
      if (((publish && (!input.detailed || input.football)) || raw.trim()) && readScore(raw, input.football) === undefined)
        return input.football ? t('أدخل لكل درجة عددًا صحيحًا من 0 إلى 10.', 'Enter a whole number from 0 to 10 for each score.') :
          t('أدخل كل درجة من 0 إلى 10.', 'Enter each score from 0 to 10.')
    }
  }
  if (input.football) return
  if (workKeys.some(key => (input.work?.[key]?.length ?? 0) > 500))
    return t('اختصر كل بند من محتوى الحلقة إلى ٥٠٠ حرف.', 'Limit each lesson detail to 500 characters.')
  if (input.marks.length > 1000) return t('الحد الأقصى 1000 علامة.', 'Use up to 1,000 marks.')
  if (!input.marks.every(validMark)) return t('راجع مواضع الكلمات والآيات.', 'Check the ayah and word positions.')
  if (input.assignment && !readRange(input.assignment))
    return t('راجع آيات الحفظ وحدود السورة.', 'Check the memorization range for this surah.')
  if (input.review && !readRange(input.review))
    return t('راجع آيات المراجعة وحدود السورة.', 'Check the revision range for this surah.')
}

export function evaluationRecord(input: EvaluationInput, lesson: Lesson, studentId: string,
  published: boolean, id: string, createdAt: string): Evaluation {
  const base = {
    id, lessonId: lesson.id, teacherId: lesson.teacherId, studentId, createdAt, published,
    attendance: input.attendance, notes: input.notes.trim(),
  }
  if (lesson.activity === 'football') {
    const record: Evaluation = { ...base, ...noQuranScores }
    if (attended(input.attendance)) for (const key of footballKeys) {
      const value = readScore(input.scores[key] ?? '', true)
      if (value !== undefined) (record.football ??= {})[key] = value
    }
    return record
  }
  const record: Evaluation = {
    ...base, ...noQuranScores,
    marks: input.marks.length ? input.marks : undefined,
    assignment: input.assignment && readRange(input.assignment),
    review: input.review && readRange(input.review),
  }
  if (attended(input.attendance)) {
    if (input.detailed) {
      record.quran = {}
      for (const key of detailedKeys) {
        const number = readScore(input.scores[key] ?? '')
        if (number !== undefined) record.quran[key] = number
      }
    } else for (const key of quranKeys) record[key] = readScore(input.scores[key] ?? '') ?? 0
    for (const key of workKeys) {
      const text = input.work?.[key]?.trim()
      if (text) (record.work ??= {})[key] = text
    }
    if (input.imported?.id === id && sameRubric(input.imported, record))
      record.schoolPercent = input.imported.schoolPercent
  }
  return record
}
