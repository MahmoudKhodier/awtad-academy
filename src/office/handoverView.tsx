import React, { useState } from 'react'
import { fullDate, timeLabel } from '../core/time'
import { Button, Line, Row, Stack, Txt, c } from '../ui'
import { Hint, ListRow, Title, join, personName, type P } from './common'
import { handover } from './handover'

function Invitation({t}:{t:P['t']}) {
  const [status,setStatus] = useState<'copied'|'failed'>()
  const draft = t('أهلًا بكم في أكاديمية أوتاد. يرجى التواصل مع الإدارة لتأكيد موعد الحصة وطريقة حضورها.',
    'Welcome to Awtad Academy. Please contact the office to confirm the lesson time and how to join.')
  async function copy() {
    try {
      const clipboard = require('expo-clipboard') as typeof import('expo-clipboard')
      setStatus(await clipboard.setStringAsync(draft) ? 'copied' : 'failed')
    } catch { setStatus('failed') }
  }
  return <Stack gap={8} style={{backgroundColor:c.pale,padding:12,borderRadius:12}}>
    <Txt weight="bold">{t('مسودة دعوة للأسرة','Family invitation draft')}</Txt>
    <Txt selectable>{draft}</Txt>
    <Row wrap>
      <Button compact variant="outline" label={t('نسخ المسودة','Copy draft')} onPress={copy}/>
      {status && <Txt size={14} color={status === 'failed' ? c.danger : c.forest} accessibilityLiveRegion="polite">
        {status === 'copied' ? t('نُسخت المسودة فقط. لم تُرسل.','Draft copied. Nothing sent.') :
          t('تعذّر النسخ. حدّد النص وانسخه يدويًا.','Couldn’t copy. Select the text and copy it manually.')}
      </Txt>}
    </Row>
  </Stack>
}

export function Handover({p}:{p:P}) {
  const {t,lang,go} = p
  const result = handover(p)
  if (!result) return null
  const title = t('الاستعداد للحصة الأولى','First lesson checklist')
  if (result.state !== 'linked') return <Stack gap={8}>
    <Title>{title}</Title>
    <Txt>{result.state === 'unlinked' ?
      t('لا يوجد ربط مؤكّد بملف الطالب. تحقّق من رمز الطالب مع الإدارة قبل البحث.',
        'No verified profile link. Confirm the student code with a manager before searching.') :
      t('الملف غير متاح لهذا الطلب. راجع الفرع والبرنامج مع الإدارة.',
        'Profile unavailable for this application. Check the branch and program with a manager.')}</Txt>
    <Hint>{t('راجع المعلّم والاشتراك والحصة في الملف. تحقّق من صلاحية دخول الأسرة بشكل منفصل.',
      'Check the teacher, subscription and lesson in the profile. Verify family access separately.')}</Hint>
    <Row><Button label={t('فتح قائمة الطلاب','Open student list')} onPress={() => go('roster')}/></Row>
  </Stack>

  const {student,teacher,term,lesson,covered,next,canInvite} = result
  function subscription() {
    if (!term) return lesson ? t('لا يظهر اشتراك سارٍ يوم الحصة','No visible active term on the lesson date') :
      t('لا يظهر اشتراك حالي أو قادم','No current or upcoming term visible')
    let status = lesson ? t('سارٍ يوم الحصة','Active on lesson date') : t('نشط','Active')
    if (term.status === 'paused') status = t('موقوف مؤقتًا','Paused')
    else if (!covered) status = lesson ? t('يبدأ بعد الحصة','Starts after the lesson') : t('قادم','Upcoming')
    return join(status,fullDate(term.start,lang)+' – '+fullDate(term.end,lang))
  }
  function openLesson() {
    if (lesson) return go('lesson',{id:lesson.id})
    const start = term?.status === 'active' && !covered ? term.start : undefined
    go('createSession',{id:student.id,...(start && {sub:start})})
  }
  const when = lesson ? join(fullDate(lesson.date,lang),timeLabel(lesson.time,lang),t('بتوقيت القاهرة','Cairo time'),
    lesson.teacherId !== student.teacherId && t('المعلّم مختلف. راجع الحصة.','Different teacher. Check the lesson.')) :
    t('لا تظهر حصة قادمة. تأكد من المعلّم قبل الحجز.','No upcoming lesson visible. Check with the teacher before booking.')
  return <Stack gap={8}>
    <Title>{title}</Title>
    <Hint>{t('استخدم «رجوع» بعد كل خطوة. للمتابعة لاحقًا، افتح الطلب من الأرشيف.',
      'Use Back after each step. To continue later, reopen this application from the archive.')}</Hint>
    <Stack gap={0}>
      <ListRow title={t('١. المعلّم الحالي','1. Current teacher')}
        detail={teacher ? personName(lang,teacher) : t('لا يظهر معلّم نشط','No active teacher visible')}
        action={<Button compact variant={next === 'profile' ? 'primary' : 'outline'} label={t('فتح الملف','Open profile')}
          onPress={() => go('student',{id:student.id})}/>}/>
      <ListRow title={t('٢. الاشتراك','2. Subscription')} detail={subscription()}
        action={<Button compact variant={next === 'subscription' ? 'primary' : 'outline'} label={t('مراجعة الاشتراك','Review subscription')}
          onPress={() => go('student',{id:student.id,sub:'subscription'})}/>}/>
      <ListRow title={t('٣. أقرب حصة ظاهرة','3. Next visible lesson')} detail={when}
        action={<Button compact variant={next === 'lesson' ? 'primary' : 'outline'} disabled={!teacher && !lesson}
          label={lesson ? t('فتح الحصة','Open lesson') : t('جدولة حصة','Schedule lesson')} onPress={openLesson}/>}/>
    </Stack>
    <Line/>
    <Hint>{t('صلاحية دخول الأسرة غير معروفة. تحقّق من هوية ولي الأمر وصلاحيته قبل التواصل.',
      'Family access is unknown. Verify the guardian’s identity and authority before contact.')}</Hint>
    {p.actor.role === 'manager' && <Row><Button compact variant="outline" label={t('حساب ولي الأمر والدعوة','Family account and invitation')}
      onPress={() => go('staff',{sub:'accounts',id:student.id})}/></Row>}
    {canInvite && <Invitation key={lang} t={t}/>}
  </Stack>
}
