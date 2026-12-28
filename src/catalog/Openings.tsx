import React, {useEffect, useState} from 'react'
import { lessonStart } from '../core/lessonTime'
import { dayLabel } from '../core/time'
import type { T } from '../core/types'
import { accents, Button, Choice, Row, Stack, Txt, c, useLang } from '../ui'
import { preferredTime, type Application, type ApplicationEdit } from './application'
import { demoOpenings, openingMinutes, readOpenings, type OpeningsRequest, type PublicOpening } from './openingsClient'

type Props = {
  t:T
  demo:boolean
  openings?:OpeningsRequest
  form:Pick<Application,'days'|'time'>
  update:(change:ApplicationEdit) => void
}

type Result = {source:OpeningsRequest; rows:PublicOpening[]; expires:number}
const example:OpeningsRequest = async () => demoOpenings()

export function Openings({t, demo, openings, form, update}:Props) {
  const lang = useLang()
  const source = demo ? example : openings
  const [attempt, setAttempt] = useState<{source:OpeningsRequest}>()
  const [result, setResult] = useState<Result>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!source || attempt?.source !== source) return
    let active = true
    setFailed(false)
    setResult(undefined)
    async function load(request:OpeningsRequest) {
      try {
        const rows = readOpenings({openings:await request()})
        if (active) setResult({source:request, rows, expires:Date.now()+5*60000})
      } catch {
        if (active) setFailed(true)
      }
    }
    void load(source)
    return () => { active = false }
  }, [source,attempt])

  function reset() {
    setAttempt(undefined)
    setResult(undefined)
  }
  useEffect(() => {
    if (!result?.rows.length) return
    const until = Math.min(result.expires, ...result.rows.map(lessonStart))
    const timer = setTimeout(reset, Math.max(0,until-Date.now()))
    return () => clearTimeout(timer)
  }, [result])

  if (!source) return null
  if (!result || result.source !== source) {
    const loading = attempt?.source === source && !failed
    return <Stack gap={6}>
      <Button compact variant="outline" accent="lessons" testID="catalog-openings" disabled={loading}
        label={loading ? t('جارٍ البحث عن مواعيد…','Checking times…') : failed
          ? t('أعد البحث عن مواعيد','Check times again') : demo
            ? t('اعرض أمثلة لمواعيد الحلقات','Show example lesson times')
            : t('اعرض مواعيد مقترحة','Show suggested times')}
        onPress={() => setAttempt({source})}/>
      {failed && <Txt accessibilityLiveRegion="polite" color={c.muted} size={14}>
        {t('تعذّر عرض المواعيد. يمكنك اختيار اليوم والوقت أدناه.','Couldn’t load times. Choose your preferred days and time below.')}
      </Txt>}
    </Stack>
  }
  if (!result.rows.length) return <Txt accessibilityLiveRegion="polite" color={c.muted} size={14}>
    {t('لا توجد اقتراحات الآن. اختر الأيام والوقت المناسبين لك أدناه.','No suggestions right now. Choose your preferred days and time below.')}
  </Txt>

  function select(row:PublicOpening) {
    if (!result || result.expires <= Date.now() || lessonStart(row) <= Date.now()) return reset()
    update(({days}) => ({days:days.includes(row.weekday) ? days : [...days,row.weekday], time:row.time}))
  }
  return <Stack gap={8} testID="catalog-opening-choices">
    <Txt weight="medium" color={accents.lessons.ink} accessibilityLiveRegion="polite">
      {(demo ? t('أمثلة للتجربة','Demo times') : t('مواعيد مقترحة','Suggested times')) +
        t(' بتوقيت القاهرة · ',' · Cairo time · ') + openingMinutes + t(' دقيقة',' min')}
    </Txt>
    <Row wrap gap={8}>
      {result.rows.map(row => <Choice key={row.date+row.time} accent="lessons"
        label={dayLabel(row.date,lang)+' · '+row.time}
        selected={form.days.includes(row.weekday) && preferredTime(form.time) === row.time}
        onPress={() => select(row)}/>)}
    </Row>
    <Txt size={14} color={c.muted}>
      {t('الاختيار يضيف اليوم ويحدّد وقتًا واحدًا لكل أيامك. الحجز يحتاج إلى تأكيد الإدارة للموعد والمعلّم.',
        'Pick a day to add it and set the time for all preferred days. The office must confirm the time and teacher before booking.')}
    </Txt>
  </Stack>
}
