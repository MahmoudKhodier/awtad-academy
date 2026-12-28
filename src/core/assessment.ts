import type { Activity, Attendance, Evaluation, FootballScores, Lesson, T } from './types'

export const quranKeys = ['memorization', 'revision', 'tajweed', 'behavior'] as const
export const detailedKeys = ['memorization', 'revision', 'tajweed', 'commitment', 'manners'] as const
export const workKeys = ['memorized', 'revised', 'curriculum'] as const
export function workNames(t: T) {
  return { memorized: t('مقدار الحفظ', 'Memorized'), revised: t('مقدار المراجعة', 'Revised'), curriculum: t('المنهج', 'Curriculum') }
}
export const footballKeys = ['skill', 'fitness', 'teamwork', 'conduct'] as const
export type ScoreKey = typeof quranKeys[number] | typeof detailedKeys[number] | keyof FootballScores
export const noQuranScores = { memorization: 0, revision: 0, tajweed: 0, behavior: 0 }

export function scoreNames(t: T): Record<ScoreKey, string> {
  return {
    memorization: t('الحفظ', 'Memorization'), revision: t('المراجعة', 'Revision'),
    tajweed: t('التجويد', 'Tajweed'), behavior: t('السلوك', 'Behavior'),
    commitment: t('الالتزام', 'Commitment'), manners: t('الأخلاق', 'Manners'),
    skill: t('المهارة', 'Skill'), fitness: t('اللياقة البدنية', 'Fitness'),
    teamwork: t('روح الفريق', 'Teamwork'), conduct: t('الانضباط والاحترام', 'Conduct'),
  }
}

export function attended(value: Attendance) {
  return value === 'present' || value === 'late'
}

export function completeFootball(scores: Evaluation['football']): scores is FootballScores {
  return !!scores && footballKeys.every(key => {
    const value = scores[key]
    return value !== undefined && Number.isInteger(value) && value >= 0 && value <= 10
  })
}

// Join the activity for display and calculation only. Older football evaluations
// can have Quran fields but no football payload. Never infer grades from those.
export type LessonReport = Evaluation & { lessonActivity?: Activity }
export function lessonReport(report: Evaluation, lesson: Lesson): LessonReport {
  const view: LessonReport = { ...report, lessonActivity: lesson.activity }
  if (lesson.activity === 'football') {
    // The reader also collects assignments and marks from the family report list.
    delete view.quran
    delete view.work
    delete view.schoolPercent
    delete view.assignment
    delete view.review
    delete view.marks
  }
  return view
}

export function isFootballReport(report: LessonReport) {
  return report.lessonActivity === undefined ? !!report.football : report.lessonActivity === 'football'
}

type Scores = Partial<Record<ScoreKey, number>>
function publishedScores(report: LessonReport): Scores | undefined {
  if (!report.published || !attended(report.attendance)) return
  if (isFootballReport(report)) return completeFootball(report.football) ? report.football : undefined
  if (!report.quran) return report
  return detailedKeys.some(key => report.quran![key] !== undefined) ? report.quran : undefined
}

export function reportGrade(report: LessonReport) {
  if (!report.published || !attended(report.attendance)) return
  if (!isFootballReport(report) && report.schoolPercent !== undefined) return report.schoolPercent
  const scores = publishedScores(report)
  if (!scores) return
  const keys = isFootballReport(report) ? footballKeys : report.quran ? detailedKeys : quranKeys
  const values = keys.map(key => scores[key]).filter(value => value !== undefined)
  if (values.length) return values.reduce((total, n) => total + n, 0) * 10 / values.length
}

export function scorePrecision(value: number, detailed: boolean) {
  const scale = detailed ? 100 : 1
  return Math.round((value + Number.EPSILON) * scale) / scale
}

export function sameRubric(a: Evaluation, b: Evaluation) {
  return !!a.quran === !!b.quran && quranKeys.every(key => a[key] === b[key]) &&
    detailedKeys.every(key => a.quran?.[key] === b.quran?.[key])
}

export function averages(reports: LessonReport[]) {
  const graded: Partial<Record<ScoreKey, number>>[] = reports.map(publishedScores).filter(row => row !== undefined)
  const footballCount = graded.filter(row => row.skill !== undefined).length
  function avg(key: ScoreKey) {
    const values = graded.map(row => row[key]).filter(value => value !== undefined)
    if (values.length) return Math.round(10 * values.reduce((sum, value) => sum + value, 0) / values.length) / 10
  }
  return { count: graded.length, footballCount, quranCount: graded.length - footballCount, avg }
}
