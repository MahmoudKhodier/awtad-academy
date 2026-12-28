import type {Evaluation, PlanItem, Route} from '../core/types'

// A report and a plan can have the same external id after a school import.
// Use the clicked action to disambiguate. A stale link must never silently
// open the active sibling's next assignment or a different report passage.
export function readingTarget(
  route: Route, family: boolean, pupilId: string,
  plan: readonly PlanItem[], reports: readonly Evaluation[],
) {
  if (!family || !route.id) return {missing: false}
  if (route.sub === 'review' || route.sub === 'assignment') {
    const assessment = reports.find(r => r.id === route.id && r.studentId === pupilId && r.published)
    if (!assessment?.[route.sub]) return {missing: true}
    return {missing: false, assessment}
  }
  const requested = plan.find(item => item.id === route.id && item.studentId === pupilId)
  if (requested) return {missing: false, requested}
  return {missing: route.id !== pupilId || !!route.sub}
}
