import { useEffect, useReducer } from 'react'
import { clockAt, fullDate, timeLabel } from '../core/time'
import { useTeacher } from './shared'

// One timeout for the visible control. Recheck after sleep and after long
// waits (native and web timers cannot represent an arbitrary future date).
export function useLessonFinish(end: number) {
  const { t, lang } = useTeacher()
  const [, refresh] = useReducer(n => n + 1, 0)
  const canFinish = () => end <= Date.now()
  const ready = canFinish()
  useEffect(() => {
    if (ready || !Number.isFinite(end)) return
    let timer: ReturnType<typeof setTimeout>
    function check() {
      const remaining = end - Date.now()
      if (remaining <= 0) refresh()
      else timer = setTimeout(check, Math.min(remaining, 86_400_000))
    }
    check()
    return () => clearTimeout(timer)
  }, [end, ready])

  let hint = ''
  if (!Number.isFinite(end)) hint = t('راجع موعد الحصة ومدتها مع الإدارة.', 'Check the lesson time and duration with the office.')
  else if (!ready) {
    const at = clockAt(new Date(end))
    hint = t('يمكن إنهاء الحصة في موعد انتهائها بتوقيت القاهرة · ', 'Lesson ends in Cairo · ') +
      fullDate(at.date, lang) + ' · ' + timeLabel(at.time, lang)
  }
  return { ready, canFinish, hint }
}
