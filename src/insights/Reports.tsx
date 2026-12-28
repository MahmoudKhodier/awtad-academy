import React, { useState } from 'react'
import { fullDate, monthName, timeLabel } from '../core/time'
import { Hint, ListRow, Rows, Title, activityName, join, lessonName, matches, personName, staffName, type P } from '../office/common'
import { Button, Card, Field, Row, Stack, Tag } from '../ui'
import { closingReview, monthlyMovements, recognition } from './model'
import { Export, ReportChoices, Summary } from './shared'

export function Closing({p,month}:{p:P;month:string}) {
  const {t,data,actor,lang,go} = p
  const report = closingReview(data,actor,month)
  const dates = fullDate(report.start,lang)+' – '+fullDate(report.end,lang)
  const title = join(t('تقرير يوم ٢٧','Day 27 review'),dates)
  const items:[string,string|number][] = [
    [t('حصص تحتاج مراجعة','Lessons to review'),report.followUp.length],
    [t('حصص مكتملة','Completed lessons'),report.complete+' / '+report.lessons],
    [t('تقارير منشورة','Published reports'),report.reports+' / '+report.expected],
    [t('دقائق تدريس','Teaching minutes'),report.minutes]
  ]
  const work:[string,number][] = [
    [t('فترات اشتراك بدأت','Terms started'),report.starts],
    [t('توقفات معتمدة','Approved stops'),report.stops],
    [actor.role === 'manager' ? t('دقائق العمل الإداري العادية','Regular office minutes') :
      t('دقائقي العادية','My regular minutes'),report.work.regular],
    [actor.role === 'manager' ? t('دقائق إضافية مسجّلة','Logged overtime minutes') :
      t('دقائقي الإضافية','My overtime minutes'),report.work.overtime]
  ]
  return <Stack>
    <Card gap={12}>
      <Title>{report.partial ? t('تقرير مبدئي حتى اليوم','Preliminary review through today') : t('المراجعة حتى يوم ٢٧','Review through the 27th')}</Title>
      <Hint>{dates} · {t('بتوقيت القاهرة','Cairo time')}</Hint>
      <Summary items={items}/>
      <Hint>{t('تُحسب الحصص المكتملة أو التي انتهى موعدها، باستثناء الملغاة. يعكس التقرير آخر تصحيحات السجل.',
        'Includes completed lessons and those past their end time. Excludes cancellations and reflects later corrections.')}</Hint>
      <Rows p={p} items={report.followUp} limit={5} empty={t('لا توجد حصص ناقصة في الفترة','No lessons need review in this period')}
        render={({lesson,missing},index) => {
          const name = join(lessonName(lang,lesson),staffName(p,lesson.teacherId))
          const when = join(fullDate(lesson.date,lang),timeLabel(lesson.time,lang))
          return <ListRow title={name} detail={when} first={index === 0 ? t('ابدأ هنا','Start here') : undefined}
            status={<Tag tone="amber" label={join(lesson.status !== 'complete' && t('لم تكتمل','Incomplete'),
              !!missing && t('تقارير متبقية','Reports missing')+' '+missing)}/>}
            action={<Button compact variant={index === 0 ? 'primary' : 'outline'} label={t('فتح الحصة','Open lesson')}
              accessibilityLabel={join(t('فتح الحصة','Open lesson'),name,when)} onPress={() => go('lesson',{id:lesson.id})}/>}/>
        }}/>
    </Card>
    <Card gap={12}>
      <Title>{t('الاشتراكات والعمل الإداري','Subscriptions and office work')}</Title>
      <Summary items={work}/>
      <Hint>{t('تشمل الفترات التجديدات، وتشمل التوقفات الإيقاف المؤقت والانسحاب المعتمدين.',
        'Starts include renewals. Stops count approved pauses and withdrawals.')}</Hint>
      <Export p={p} title={title} rows={[...items,...work]} label={t('نسخ ملخص الفترة','Copy period summary')}/>
    </Card>
  </Stack>
}

export function Movements({p,month}:{p:P;month:string}) {
  const {t,data,lang,go} = p
  const [filter,choose] = useState<'all'|'first'|'later'|'stops'>('all')
  const [q,search] = useState('')
  const {start,end,rows,newTerms,later,pauses,withdrawals} = monthlyMovements(data,month)
  const title = t('الاشتراكات الجديدة والتوقفات','New subscriptions and stops')
  const labels = {first:t('أول فترة مسجّلة','First recorded term'),later:t('فترات لاحقة','Later terms'),
    pause:t('إيقاف مؤقت','Pause'),withdraw:t('انسحاب','Withdrawal')}
  const dates = fullDate(start,lang)+' – '+fullDate(end,lang)
  const students = new Map(data.students.map(s => [s.id,s]))
  const shown = rows.filter(row => filter === 'all' || filter === row.kind || (filter === 'stops' && 'ticket' in row))
    .flatMap(row => {
      const student = students.get(row.studentId)
      if (!student || !matches(q,student.name,student.nameEn,student.branch)) return []
      const program = 'term' in row ? row.term.activity : row.ticket.stopTerm?.activity
      return [{id:row.id,row,name:personName(lang,student),program:program ? activityName(t,program) : ''}]
    })
  return <Card>
    <Title>{title}</Title>
    <Hint>{dates} · {t('بتوقيت القاهرة','Cairo time')}</Hint>
    <Summary items={[[labels.first,newTerms],[labels.later,later],[labels.pause,pauses],[labels.withdraw,withdrawals]]}/>
    <Hint>{t('أول فترة لكل طالب في كل برنامج حسب السجل المتاح. تُحسب التوقفات يوم اعتماد الطلب.',
      'First term per student and program in the available records. Stops use the approval date.')}</Hint>
    <ReportChoices options={[[ 'all',t('الكل','All')],['first',labels.first],['later',labels.later],
      ['stops',t('التوقفات','Stops')]] as const} value={filter} onChange={choose}/>
    <Field label={t('بحث باسم الطالب أو الفرع','Find student or branch')} value={q} onChangeText={search}/>
    <Rows p={p} items={shown} empty={t('لا توجد حركة مطابقة لهذه الفترة','No matching records in this period')}
      render={({row,name,program}) => {
        const date = fullDate(row.date,lang)
        const label = 'term' in row ? t('مراجعة الاشتراك','Review subscription') : t('فتح الطلب','Open request')
        return <ListRow title={name} detail={join(date,program)}
          status={<Tag label={labels[row.kind]} tone={'term' in row ? 'green' : 'gray'}/>}
          action={<Button compact variant="outline" label={label} accessibilityLabel={join(label,name,date,program)}
            onPress={() => 'term' in row ? go('student',{id:row.studentId,sub:'subscription'}) : go('requests',{id:row.ticket.id})}/>}/>
      }}/>
    {!!shown.length && <Export p={p} title={join(title,dates)} label={t('نسخ النتائج','Copy results')+' ('+shown.length+')'}
      rows={[[t('التاريخ','Date'),t('الطالب','Student'),t('البرنامج','Program'),t('الحركة','Event')],
        ...shown.map(({row,name,program}) => [row.date,name,program,labels[row.kind]])]}/>}
  </Card>
}

export { Stops } from './StopReport'

export function Recognition({p,month}:{p:P;month:string}) {
  const {t,data,lang,go} = p
  const [query,setQuery] = useState('')
  const title = join(t('أهل القرآن · ترشيحات المعلّمين','Ahl al-Quran · Teacher nominations'),monthName(month,lang))
  const list = recognition(data,month).map(item => ({...item,name:personName(lang,item.student),
    teachers:item.teachers.map(id => staffName(p,id)).join(t('، ', ', '))}))
    .filter(({student,teachers}) => matches(query,student.name,student.nameEn,teachers))
    .sort((a,b) => a.name.localeCompare(b.name,lang))
  return <Card>
    <Title>{title}</Title>
    <Hint>{t('كل طالب من برنامجي القرآن يظهر مرة واحدة بترشيح سارٍ لهذا الشهر. الترتيب أبجدي.',
      'Each online or on-site Quran student with a current nomination appears once, in alphabetical order.')}</Hint>
    <Field label={t('بحث باسم الطالب أو المعلّم','Find student or teacher')} value={query} onChangeText={setQuery}/>
    <Rows p={p} items={list} empty={query ? t('لا توجد أسماء مطابقة','No names match') :
      t('لا توجد ترشيحات لهذا الشهر','No nominations this month')} render={({student,name,teachers}) =>
      <ListRow title={name} detail={teachers}
        action={<Button compact variant="outline" label={t('ملف الطالب','Student profile')}
          accessibilityLabel={join(t('ملف الطالب','Student profile'),name)} onPress={() => go('student',{id:student.id})}/>}/>}/>
    <Row wrap><Button compact variant="outline" label={t('إدارة الترشيحات','Manage nominations')}
      onPress={() => go('faculty',{sub:'nomination'})}/></Row>
    {!!list.length && <Export p={p} title={title} label={t('نسخ الأسماء المعروضة','Copy listed names')+' ('+list.length+')'}
      rows={[[t('الطالب','Student'),t('المعلّم','Teacher')],...list.map(row => [row.name,row.teachers])]}/>}
  </Card>
}
