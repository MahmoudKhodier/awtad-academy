import React, { useMemo, useState } from 'react'
import { today } from '../core/time'
import { Hint, type P } from '../office/common'
import { Card, Stack, Txt } from '../ui'
import { Minutes, MinutesEditor, type Editing } from './WorkLog'
import { Closing, Movements, Recognition, Stops } from './Reports'
import { Usage } from './Usage'
import { reportData } from './model'
import { indigo, Period, ReportChoices, Restricted } from './shared'

type Page = 'closing'|'minutes'|'movements'|'stops'|'usage'|'recognition'

export function StaffInsights(p:P) {
  const {actor,data,route} = p
  const visible = useMemo(() => reportData(data,actor),[data,actor])
  if (!visible || (route.id === 'usage' && actor.role !== 'manager')) return <Restricted p={p}/>
  return <Reports key={JSON.stringify([actor.id,actor.role,actor.branchScope,p.demo,route.id])} {...p} data={visible}/>
}

function Reports(p:P) {
  const {t,actor,route} = p
  const options:[Page,string][] = [
    ['closing',t('تقرير يوم ٢٧','Day 27 review')],
    ['minutes',t('سجل الدقائق','Minutes log')],
    ['movements',t('حركة الاشتراكات','Subscription activity')],
    ['stops',t('أسباب التوقف','Stop reasons')],
    ['recognition',t('أهل القرآن','Ahl al-Quran')]
  ]
  if (actor.role === 'manager') options.push(['usage',t('دخول الأسر','Family sign-ins')])
  const [page,setPage] = useState<Page>(options.find(([key]) => key === route.id)?.[0] ?? 'closing')
  const [month,setMonth] = useState(() => today().slice(0,7))
  const [annual,setAnnual] = useState(month)
  const [staffId,selectStaff] = useState('')
  const [editing,setEditing] = useState<Editing>()
  const scrollTop = (p as P & {scrollTop?:()=>void}).scrollTop
  const title = t('التقارير الدورية','Periodic reports')
  if (editing) return <MinutesEditor p={p} editing={editing} close={(date,savedStaff) => {
    if (date) setMonth(date.slice(0,7))
    if (staffId && savedStaff) selectStaff(savedStaff)
    setEditing(undefined)
    scrollTop?.()
  }}/>
  return <Stack>
    <Card gap={12}>
      <Txt size={21} weight="bold" color={indigo} heading>{title}</Txt>
      {!!actor.branchScope && <Hint>{t('بيانات الفرع فقط','Branch records only')} · {actor.branchScope}</Hint>}
      <ReportChoices options={options} value={page} onChange={setPage}/>
      {page === 'stops' ? <Period p={p} month={annual} setMonth={setAnnual} annual/> :
        page !== 'usage' && <Period p={p} month={month} setMonth={setMonth}/>}
    </Card>
    {page === 'closing' && <Closing p={p} month={month}/>}
    {page === 'minutes' && <Minutes p={p} month={month} selected={staffId} select={selectStaff}
      edit={value => {setEditing(value);scrollTop?.()}}/>}
    {page === 'movements' && <Movements p={p} month={month}/>}
    {page === 'stops' && <Stops key={annual.slice(0,4)} p={p} year={annual.slice(0,4)}/>}
    {page === 'recognition' && <Recognition p={p} month={month}/>}
    {page === 'usage' && actor.role === 'manager' && <Usage p={p}/>}
  </Stack>
}
