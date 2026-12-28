import React, { useMemo, useState } from 'react'
import { fullDate, today } from '../core/time'
import { Hint, ListRow, Rows, Title, activityName, join, matches, personName, type P } from '../office/common'
import { Button, Card, Field, Row, Stack } from '../ui'
import { Export, Summary } from './shared'
import { annualStops, type StopCase } from './stops'

type Selection = {list:'year'|'nonrenewals'|'undated'} | {list:'reason'; id:string}

export function Stops({p,year}:{p:P;year:string}) {
  const {t,data,lang,go} = p
  const [selected,select] = useState<Selection>()
  const [query,setQuery] = useState('')
  const [studentQuery,search] = useState('')
  const day = today()
  const report = useMemo(() => annualStops(data,year,day),[data,year,day])
  const {rows,groups,students,withdrawals,pauses,nonrenewals,undated} = report
  const title = join(t('حصر أسباب التوقف','Annual stop reasons'),year)
  const unnamed = t('لم يُذكر سبب','No reason given')
  const labels = {
    pause:t('إيقاف مؤقت معتمد','Approved pause'),withdraw:t('انسحاب معتمد','Approved withdrawal'),
    officePause:t('إيقاف مؤقت في سجل الإدارة','Paused in office records'),
    officeEnd:t('إنهاء مبكر في سجل الإدارة','Ended early in office records'),
    nonrenewal:t('لا يوجد تجديد متصل','No continuous renewal')
  }
  const off = t('التجديد التلقائي متوقف حسب السجل','Auto-renewal off in records')
  const gap = t('انقطاع مستنتج من المدد','Gap inferred from terms')
  const unknown = t('تاريخ القرار غير مسجّل','Decision date unknown')
  const undatedTitle = t('بلا تاريخ قرار · خارج إجمالي السنة','Undated decisions · Excluded from year totals')
  const group = selected?.list === 'reason' ? groups.find(g => g.id === selected.id) : undefined
  const cases:StopCase[] | undefined = selected?.list === 'year' ? rows : selected?.list === 'nonrenewals'
    ? nonrenewals : selected?.list === 'undated' ? undated : group?.items

  function open(selection?:Selection) {
    search('')
    select(selection)
    const {scrollTop} = p as P & {scrollTop?:()=>void}
    scrollTop?.()
  }

  if (cases) {
    const heading = group ? group.reason || unnamed : selected?.list === 'undated' ? undatedTitle :
      selected?.list === 'nonrenewals' ? join(labels.nonrenewal,year) : title
    const pupils = new Map(data.students.map(s => [s.id,s]))
    const shown = cases.filter(row => {
      const student = pupils.get(row.studentId)
      return student && matches(studentQuery,student.name,student.nameEn,student.branch)
    })
    return <Card>
      <Row wrap><Button compact variant="outline" label={t('كل الأسباب','All reasons')} onPress={() => open()}/></Row>
      <Title>{heading} · {shown.length}</Title>
      <Field label={t('بحث باسم الطالب أو الفرع','Find student or branch')} value={studentQuery} onChangeText={search}/>
      <Rows p={p} items={shown} empty={t('لا توجد حالات مطابقة','No matching cases')} render={row => {
        const name = personName(lang,pupils.get(row.studentId))
        const program = row.activity && activityName(t,row.activity)
        const period = row.start && row.end && fullDate(row.start,lang)+' – '+fullDate(row.end,lang)
        const date = row.kind === 'nonrenewal' ? t('نهاية المدة','Term end')+' '+fullDate(row.date,lang) :
          row.date ? t('الموافقة','Approved on')+' '+fullDate(row.date,lang) : unknown
        const evidence = row.kind === 'nonrenewal' ? join(row.renewalOff ? off : gap,
          row.nextStart && t('بداية المدة التالية','Next term starts')+' '+fullDate(row.nextStart,lang)) : undefined
        const label = 'ticketId' in row ? t('فتح الطلب','Open request') : t('مراجعة الاشتراك','Review subscription')
        return <ListRow title={join(name,program)} detail={join(labels[row.kind],date)}
          action={<Button compact variant="outline" label={label} accessibilityLabel={join(label,name,program,period,date)}
            onPress={() => 'ticketId' in row ? go('requests',{id:row.ticketId}) :
              go('student',{id:row.studentId,sub:'subscription'})}/>}>
          <Hint>{join(row.kind !== 'nonrenewal' && period,evidence,row.reason || unnamed)}</Hint>
        </ListRow>
      }}/>
    </Card>
  }

  const filtered = groups.filter(g => matches(query,g.reason || unnamed))
  const split = (g:typeof groups[number]) => {
    const paused = g.items.filter(r => r.kind === 'pause').length
    return [paused,g.items.length-paused]
  }
  const pause = t('إيقاف مؤقت','Pauses'), withdraw = t('انسحاب','Withdrawals')
  const countOff = nonrenewals.filter(r => r.renewalOff).length
  const officePauses = undated.filter(r => r.kind === 'officePause').length
  const officeEnds = undated.filter(r => r.kind === 'officeEnd').length
  const missingApprovals = undated.length-officePauses-officeEnds
  const summary:[string,number][] = [
    [t('حالات السنة','Cases in selected year'),rows.length],[t('طلاب','Students'),students],
    [t('طلبات معتمدة','Approved requests'),pauses+withdrawals],[labels.nonrenewal,nonrenewals.length]
  ]
  return <Stack>
    <Card>
      <Title>{title}</Title>
      <Summary items={summary}/>
      <Hint>{t('بتوقيت القاهرة، حسب تاريخ الموافقة أو نهاية المدة بعد انقضائها. غياب التجديد لا يوضّح سبب التوقف.',
        'Counted by approval date or term end in Cairo. A gap alone gives no reason for stopping.')}</Hint>
      {!!rows.length && <Row wrap>
        <Button label={t('عرض كل حالات سنة ','View all cases for ')+year} onPress={() => open({list:'year'})}/>
        <Export p={p} title={title} rows={[...summary,[pause,pauses],[withdraw,withdrawals],[off,countOff],[gap,nonrenewals.length-countOff]]}
          label={t('نسخ ملخص السنة','Copy annual summary')}/>
      </Row>}
      {!!nonrenewals.length && <ListRow title={labels.nonrenewal} detail={join(off+' '+countOff,gap+' '+(nonrenewals.length-countOff))}
        action={<Button compact variant="outline" label={t('عرض حالات عدم التجديد','View nonrenewals')+' ('+nonrenewals.length+')'}
          onPress={() => open({list:'nonrenewals'})}/>}/>}
    </Card>
    {!!undated.length && <Card>
      <Title>{undatedTitle}</Title>
      <Hint>{join(!!officePauses && labels.officePause+' '+officePauses,!!officeEnds && labels.officeEnd+' '+officeEnds,
        !!missingApprovals && t('طلبات معتمدة بلا تاريخ','Approvals without dates')+' '+missingApprovals)}</Hint>
      <Hint>{t('تشمل كل السنوات. لا يُعرف تاريخ القرار من تواريخ الاشتراك.','All years. Term dates do not establish when the decision was made.')}</Hint>
      <Button variant="outline" label={t('عرض الحالات بلا تاريخ','View undated cases')+' ('+undated.length+')'}
        onPress={() => open({list:'undated'})}/>
    </Card>}
    <Card>
      <Title>{t('أسباب الطلبات المعتمدة','Reasons from approved requests')}</Title>
      <Hint>{join(pause+' '+pauses,withdraw+' '+withdrawals)}</Hint>
      {!!groups.length && <Field label={t('البحث في الأسباب','Search reasons')} value={query} onChangeText={setQuery}/>}
      <Rows p={p} items={filtered} empty={groups.length ? t('لا يوجد سبب مطابق','No matching reason') :
        t('لا توجد طلبات توقف معتمدة في هذه السنة','No approved stop requests this year')} render={g => {
          const [a,b] = split(g)
          return <ListRow title={g.reason || unnamed} detail={join(pause+' '+a,withdraw+' '+b)}
            action={<Button compact variant="outline" label={t('عرض الطلبات','View requests')+' ('+g.items.length+')'}
              accessibilityLabel={join(t('عرض الطلبات','View requests'),g.reason || unnamed)}
              onPress={() => open({list:'reason',id:g.id})}/>}/>
        }}/>
      {!!filtered.length && <Export p={p} title={join(title,t('الطلبات المعتمدة','Approved requests'))}
        rows={[[t('السبب','Reason'),pause,withdraw,t('الإجمالي','Total')],
          ...filtered.map(g => [g.reason || unnamed,...split(g),g.items.length])]}
        label={t('نسخ الأسباب المعروضة وأعدادها','Copy listed reasons and counts')}/>}
    </Card>
  </Stack>
}
