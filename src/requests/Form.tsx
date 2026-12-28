import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CheckCircle2, History, Send } from 'lucide-react-native'
import { maskedEmail } from '../core/time'
import { Button, Card, Choice, Field, Line, NoticeBox, Row, Section, Split, Stack, Txt, c } from '../ui'
import { discard, draftFor, draftKey, recordedFor, remember, send, sourceOf, subscribe } from './drafts'
import { actionName, initialDraft, isChange, isLesson, isTerm, review, when, type Action, type Draft } from './model'
import { ScheduleFields, type Editor } from './ScheduleFields'
import { requiresReview } from './booking'
import { advance } from './calendar'
import type { Family } from './scope'
import { Fact, Help, LessonSummary, Meta, Missing, nameOf, RequestFacts, Status, useClock } from './shared'
import { SubscriptionFields } from './Subscriptions'

function Fields(editor:Editor) {
  const {p,form,edit,busy} = editor
  const {t,lang,child} = p
  const {action} = form
  if (action==='email') return <Stack>
    <Fact title={t('البريد الحالي','Current email')} value={maskedEmail(child.email)} latin/>
    <Field label={t('بريد ولي الأمر الجديد','New guardian email')} maxLength={254} keyboardType="email-address"
      autoCapitalize="none" autoCorrect={false} value={form.email} editable={!busy}
      onChangeText={email=>edit({email})} placeholder="name@example.com"/>
    <Meta>{t('تتحقق الإدارة من الهوية والبريد قبل تحديث بيانات هذا الطالب فقط. لا تتغيّر بيانات تسجيل الدخول.',
      'The office verifies your identity and address before updating this student only. Sign-in details stay the same.')}</Meta>
  </Stack>
  if (action==='link') return <Stack>
    <Field label={t('رمز الطالب للأخ أو الأخت','Sibling’s student code')} value={form.code} editable={!busy}
      maxLength={96} autoCapitalize="none" autoCorrect={false} onChangeText={code=>edit({code})}
      hint={t('استخدم رمز الطالب الذي أعطته الأكاديمية للأسرة.','Use the student code the academy gave your family.')}/>
    <Meta>{t('تتحقق الإدارة من الولاية على الطالبين قبل الربط. لا يُعرض ملف آخر بمجرد إدخال الرمز.',
      'The office verifies guardianship of both children before linking. Entering a code alone does not reveal another profile.')}</Meta>
  </Stack>
  const related = p.lessons.find(l=>l.id===form.lessonId)
  const label = action==='support' ? t('سؤالك للإدارة','Your question for the office') :
    action==='excuse' ? t('سبب الاعتذار (اختياري)','Reason for absence (optional)') :
    action==='permanent' ? t('تفاصيل إضافية (اختياري)','Additional details (optional)') :
    isChange(action) ? t('سبب التغيير (اختياري)','Reason for the change (optional)') :
    t('ملاحظات للإدارة (اختياري)','Note to the office (optional)')
  return <Stack>
    {isLesson(action) && <ScheduleFields {...editor}/>}
    {action==='excuse' && <Field label={t('اسم مقدّم الاعتذار (اختياري)','Name on the excuse (optional)')}
      value={form.sender??''} onChangeText={sender=>edit({sender})} maxLength={80} editable={!busy}/>}
    {isTerm(action) && <SubscriptionFields {...editor}/>}
    {action==='reactivate' && related && <Stack gap={8}>
      <Meta>{t('آخر حلقة تسببت في الإيقاف. تراجع الإدارة الحضور ثم ترد هنا. لن يتغيّر سجل الغياب.',
        'The lesson that triggered the hold is shown below. The office reviews your request without changing attendance.')}</Meta>
      <LessonSummary p={p} lesson={related}/>
    </Stack>}
    {action==='support' && related && <LessonSummary p={p} lesson={related}/>}
    <Field label={label} multiline maxLength={2000} value={form.note} editable={!busy} onChangeText={note=>edit({note})}
      hint={t('لا تكتب كلمات مرور أو رموز تحقق أو بيانات دفع.','Leave out passwords, verification codes and payment details.')}/>
  </Stack>
}

function Confirmation({p,form,ids}:{p:Family;form:Draft;ids:string[]}) {
  const {t,go} = p
  const records=ids.map(id=>p.tickets.find(x=>x.id===id))
  const direct=records[0]?.booking?.kind==='direct' && records[0].status==='approved'
  return <Card>
    <Row><CheckCircle2 color={c.primary} size={24}/>
      <Txt heading weight="bold" size={20}>{t('تم تسجيل الطلب','Request recorded')}</Txt></Row>
    <Txt weight="medium">{nameOf(p.child,p.lang)}</Txt>
    {direct && <Meta>{t('تم تغيير موعد الحلقة وإبلاغ المعلّم.','Lesson moved and teacher notified.')}</Meta>}
    {ids.map((id,i)=>{
      const record=records[i]
      const action=record?.changeType ?? record?.kind ?? (i && form.action==='excuse'?'makeup':form.action)
      return <Stack key={id} gap={6}>
        {record && <Row wrap>
          <Status ticket={record}/>
          {record.requestedDate && record.requestedTime && <Meta>{when(p.lang,{date:record.requestedDate,time:record.requestedTime})}</Meta>}
        </Row>}
        <Button label={t('متابعة الطلب · ','Track request · ')+actionName(t,action)+(ids.length>1?' · '+(i+1):'')}
          onPress={()=>go('request',{id})}/>
      </Stack>
    })}
    <Button variant="outline" label={t('طلب جديد','New request')} onPress={()=>go('request',{sub:'new'})}/>
  </Card>
}

export function RequestForm({p,action}:{p:Family;action:Action}) {
  const {t,lang,route} = p
  const now = useClock()
  const key = draftKey(p)
  const stored = useSyncExternalStore(subscribe,()=>draftFor(key),()=>draftFor(key))
  const initialForm=()=>({...initialDraft(p,action,now),instant:true})
  const [initial,setInitial] = useState(initialForm)
  const [clearing,setClearing] = useState(false)
  const [sent,setSent] = useState<string[]>()
  const mounted = useRef(true)
  useEffect(()=>{
    mounted.current = true
    return ()=>{mounted.current = false}
  },[])
  const form = stored?.form ?? initial
  const busy = !!stored?.pending || p.busy
  const lesson = p.lessons.find(l=>l.id===form.lessonId)
  const preview = review(p,form,now)
  const stale = stored && (stored.changed || stored.source!==sourceOf(p,form))
  const edit = (patch:Partial<Draft>)=>{
    if (busy) return
    setClearing(false)
    remember(p,{...form,...patch})
  }

  const recorded=sent ?? recordedFor(p)
  if (recorded) return recorded.length ? <Confirmation p={p} ids={recorded} form={form}/> : <Missing p={p}/>
  if (route.id && ((isLesson(action) || action==='support') && !p.lessons.some(l=>l.id===route.id) ||
    isTerm(action) && !p.terms.some(s=>s.id===route.id) ||
    (action==='email'||action==='link') && route.id!==p.child.id)) return <Missing p={p}/>

  async function submit() {
    if (busy || stale || clearing || 'issue' in preview) return
    const ids = await send(p,form,preview)
    if (!ids || !mounted.current) return
    setSent(ids)
    if ('requests' in preview && form.receiptNow) {
      const index=preview.requests.findIndex(r=>r.booking?.amount)
      if (index>=0) {p.go('payments',{id:ids[index],sub:'change'});return}
    }
    p.toast('requests' in preview && preview.requests[0]?.booking?.kind==='direct' ?
      t('تغيّر الموعد وأُبلغ المعلّم','Lesson moved and teacher notified') : p.demo ? t('حُفظ الطلب في النسخة التجريبية','Request saved in the demo') :
      t('تم تسجيل الطلب لدى الإدارة','The office received your request'))
    p.go('request',{id:ids[0]})
  }

  const schedule = isChange(form.action) || form.action==='makeup'
  const title = schedule ? t('تغيير المواعيد','Schedule changes') : actionName(t,form.action)
  const multiple = 'requests' in preview && preview.requests.length>1
  const reviewOnly = 'requests' in preview && preview.requests.every(item=>item.booking?.kind==='review' ||
    item.stopTerm && item.starts && item.starts>item.stopTerm.end)
  const reviewed='requests' in preview ? preview.requests : []
  // Before a time is picked, the same lesson checks as changeTerms tell the
  // family what confirmation does. An actual quote always takes precedence.
  const notice=lesson && (form.action==='temporary'||form.action==='permanent') && advance(lesson,now)
  const closed=notice && notice.closed && notice.future
  const direct=reviewed.length ? reviewed[0]?.booking?.kind==='direct' :
    !!(form.action==='temporary' && form.instant && lesson?.activity==='online' && notice && notice.future &&
       !closed && !requiresReview(p.data,lesson,p.child.id) && !p.bookingView?.manual.includes(lesson.id))
  const paid=reviewed.filter(r=>r.booking?.amount)
  const hold=paid.some(r=>r.booking?.kind==='hold')
  const label = closed ? t('انتهت مهلة التغيير','Change deadline passed') :
    direct ? t('تأكيد تغيير الحلقة مجانًا','Confirm free lesson change') :
    form.action==='withdraw' && form.starts==='immediate' ? t('إرسال طلب الانسحاب الآن','Request withdrawal now') :
    paid.length && form.receiptNow ? t('تسجيل الطلب وفتح الإيصال','Save request and open receipt') :
    hold ? t('حجز المواعيد لمدة 24 ساعة','Reserve times for 24 hours') :
    reviewOnly ? t('إرسال للمراجعة فقط','Send for review only') :
    multiple && form.action!=='excuse' ? t('إرسال الطلبات معًا','Send requests together') :
    multiple ? t('إرسال الاعتذار وطلب التعويض','Send excuse and make-up request') :
    form.action==='excuse' ? t('إرسال الاعتذار','Send excuse') :
    form.action==='support' ? t('إرسال السؤال للإدارة','Send question to office') :
    form.action==='withdraw' ? t('إرسال طلب الانسحاب','Send withdrawal request') :
    t('إرسال الطلب للإدارة','Send request to office')
  const changed = stored?.ids.find(id=>p.tickets.some(r=>r.id===id))
  return <Split ratio={1.4} at={850}>
    <Card>
      <Section title={title} subtitle={nameOf(p.child,lang)}/>
      <Fields {...{p,form,edit,now,busy,direct}}/>
    </Card>
    <Stack>
      <Card>
        <Section title={t('ملخص الطلب','Request summary')} subtitle={direct || closed ? nameOf(p.child,lang) : nameOf(p.child,lang)+' · '+t('إلى إدارة الأكاديمية','To the academy office')}/>
        {'issue' in preview ? <Stack gap={9}>
          <Txt weight="medium" color={c.forest}>{actionName(t,form.action)}</Txt>
          {form.appointment && lesson && <Meta>{when(lang,form.appointment)}</Meta>}
          <NoticeBox text={preview.issue} tone={stored ? 'error' : 'info'}/>
          {form.action==='duration' && !!form.duration && !preview.existing && <Help p={p} lesson={lesson}/>}
          {preview.existing && <Button variant="outline" label={t('متابعة الطلب','Track request')}
            onPress={()=>p.go('request',{id:preview.existing!.id})}/>}
        </Stack> : <>
          {preview.requests.map((item,i)=><Stack gap={10} key={item.kind+'-'+i}>
            <Line/><RequestFacts item={item}/>
          </Stack>)}
          {multiple && form.action!=='excuse' && <Meta>{t('عدد الطلبات','Requests')+' · '+preview.requests.length+'. '+t(
            'تُرسل معًا ويُراجع كل موعد على حدة. يمكنك إلغاء الطلب المعلّق قبل رفع الإيصال.',
            'Sent together and reviewed individually. You can cancel a pending request before submitting its receipt.')}</Meta>}
          {multiple && form.action==='excuse' && <Meta>{t('سيُسجّل طلبان معًا. لكل طلب قرار مستقل ويمكن إلغاؤه على حدة.',
            'Two requests will be recorded together. Each has its own decision and cancellation.')}</Meta>}
          {direct && <Meta>{t('سيتغيّر موعد هذه الحلقة فقط. يصلك تأكيد ويُبلّغ المعلّم تلقائيًا.','Only this lesson will move. You and the teacher will be notified.')}</Meta>}
          {paid.length>0 && <Stack gap={9}>
            {hold && <NoticeBox text={t('ارفع الإيصال المطابق خلال ٢٤ ساعة من تسجيل الطلب حتى لا يُلغى الحجز. يلزم اعتماد الإيصال والجدول قبل أول موعد.',
              'Submit matching proof within 24 hours to keep these times. The office must approve both the receipt and the schedule before the first lesson.')}/>}
            {paid.length>1 && <Meta>{t('لكل طلب إيصال منفصل. ابدأ بالأول ثم أكمل البقية من الطلبات المرتبطة.','Each request needs its own receipt. Start with the first and open the others from related requests.')}</Meta>}
            <Txt weight="bold">{t('متى ترفع الإيصال؟','When will you submit your receipt?')}</Txt>
            <Row wrap>
              <Choice label={t('الآن','Now')} selected={!!form.receiptNow} disabled={busy} onPress={()=>edit({receiptNow:true})}/>
              <Choice label={t('لاحقًا','Later')} selected={!form.receiptNow} disabled={busy} onPress={()=>edit({receiptNow:false})}/>
            </Row>
            {form.receiptNow && <Meta>{t('نسجّل الطلب أولًا ثم نفتح الإيصال. إذا انقطع الرفع، أكمله من تفاصيل الطلب قبل انتهاء المهلة.',
              'We save your request first. If the upload stops, reopen the request and finish before the deadline.')}</Meta>}
            <Meta>{t('لا تُحوّل أموال من التطبيق. لا يتغيّر جدولك الأصلي حتى توافق الإدارة.','No funds move in this app. Original lessons stay in place until office approval.')}</Meta>
          </Stack>}
          {!direct && !paid.length && !reviewOnly && (schedule || form.makeup) && <Meta>{reviewed[0]?.booking?.kind==='free' ?
            t('تراجع الإدارة الموعد قبل تغيير الجدول.','The office reviews the time before changing the schedule.') :
            isChange(form.action) && form.action!=='temporary' ?
            t('تراجع الإدارة جدول المعلم الكامل وتؤكد الموعد وأي رسوم. لم يُحجز موعد بعد.',
              'The office checks the full timetable and confirms the time and any fees. No booking is made here.') :
            t('الموعد مقترح حتى تراجعه الإدارة في جدول المعلم الكامل وتؤكده.',
              'The office must check the full timetable and confirm this proposed time.')}</Meta>}
          {isTerm(form.action) && <Meta>{t('لا يتغيّر الاشتراك ولا يُخصم مبلغ بمجرد إرسال الطلب.',
            'Sending this request leaves your subscription unchanged and takes no payment.')}</Meta>}
        </>}
        {stale && <Stack gap={9}>
          <NoticeBox tone="error" text={t('تغيّرت التفاصيل أثناء الكتابة. راجع البيانات المعروضة قبل الإرسال.',
            'Details changed while you were editing. Review the updated information before sending.')}/>
          <Button variant="outline" label={t('راجعت البيانات الحالية','I checked the updated details')}
            onPress={()=>remember(p,form,true)} disabled={busy}/>
        </Stack>}
        {stored?.failed && <NoticeBox tone="error" text={t('لم يتأكد الحفظ. مسودتك باقية. راجع سجل الطلبات قبل المحاولة مجددًا.',
          'Could not confirm the save. Your draft is here. Check request history before retrying.')}/>}
        {changed ? <Button label={t('عرض الطلب المسجّل','View recorded request')} onPress={()=>p.go('request',{id:changed})}/> :
          <Button label={stored?.pending ? t('جارٍ الحفظ…','Saving…') : label} icon={direct?CheckCircle2:Send} testID="send-request"
            disabled={busy || !!stale || clearing || 'issue' in preview} onPress={submit}/>}
        {stored && !busy && (clearing ? <Stack gap={8}>
          <Txt weight="medium">{t('هل تريد مسح ما كتبته في هذا الطلب؟','Discard your edits to this request?')}</Txt>
          <Row wrap>
            <Button compact variant="danger" label={t('مسح المسودة','Discard draft')} onPress={()=>{
              discard(key);setInitial(initialForm());setClearing(false)
            }}/>
            <Button compact variant="outline" label={t('متابعة الكتابة','Keep editing')} onPress={()=>setClearing(false)}/>
          </Row>
        </Stack> : <Button compact variant="text" label={t('مسح المسودة','Discard draft')} onPress={()=>setClearing(true)}/>)}
      </Card>
      <Button variant="outline" icon={History} label={schedule ? t('سجل تغيير المواعيد','Schedule change history') : t('سجل الطلبات','Request history')}
        onPress={()=>p.go('request',schedule ? {sub:'schedule'} : undefined)}/>
    </Stack>
  </Split>
}
