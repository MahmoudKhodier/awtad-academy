import React, { useState, useSyncExternalStore } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2, MapPin, MessageCircle, UserRound, Wallet, type LucideIcon } from 'lucide-react-native'
import { Button, Card, Choice, Line, NoticeBox, Row, Section, Split, Stack, Txt, c, useLayout } from '../ui'
import { pick } from '../ui/palette'
import type { Activity } from '../core/types'
import { stageTitle } from './application'
import { currentDraft, draftKey, latestReference, programSelection, receivedRequest, subscribe } from './drafts'
import { branchName, describe, intentName, intents, programName, refundDifference, type Branch, type Intent } from './content'
import type { LinkId } from './destinations'
import { CopyValue, RequestReference } from './Fields'
import { HandoffScreen } from './HandoffScreen'
import { accents, activityActions, activityColors } from './palette'
import { campDestination } from './publicConfig'
import { Articles, Links, Policies, SymbolBox, useChoiceStyle, type CatalogProps } from './shared'
import { Illustration } from './Illustration'

const contacts: Record<Activity, LinkId[]> = {
  online: ['officeCall','email'], onsite: ['onsite','onsiteCall','group','private'],
  football: ['football','map'], nursery: ['nursery','nurseryCall','map','nurseryPoster'],
  camp: ['campForm','map','campPoster','campDetails'], course: ['course','home'],
}

function Start({p, activity, branch, intent, choose}: {
  p: CatalogProps; activity: Activity; branch: Branch; intent: Intent; choose:(value:Intent)=>void
}) {
  const {t, actor, go, demo} = p
  const {ar} = useLayout()
  const choice = useChoiceStyle()
  const kinds: Record<Intent,string> = {
    join: t('انضمام','Enrolment'), private: t('حلقة فردية','Private'),
    group: activity === 'online' ? intentName(t, 'group', activity) : t('مجموعة','Group'),
    trial: t('تجربة مجانية','Free trial'), placement: t('تحديد مستوى','Placement'), interest: t('استفسار','Enquiry'),
  }
  const key = draftKey(actor, demo, activity, intent)
  const snapshot = () => currentDraft(key)
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot)
  const receipt = () => latestReference(key)
  const previous = useSyncExternalStore(subscribe, receipt, receipt)
  const onlineGroup = activity === 'online' && intent === 'group'
  const label = onlineGroup ? t('ابدأ الاستفسار', 'Start group enquiry') : intentName(t, intent, activity)
  const start = () => go('register', {activity, sub: [intent, draft?.stage ?? 'student', draft?.form.branch ?? branch].join(':')})
  const action = !demo ? label : intent === 'join' ? t('جرّب طلب الانضمام','Try an application') :
    intent==='trial'?t('جرّب طلب تمرينة مجانية','Try a free trial request'):t('تجربة · ','Demo · ')+label
  return <Stack gap={9}>
    {intents[activity].length > 1 && <Stack gap={8}>
      <Txt weight="medium" color={c.forest}>{t('ما نوع الطلب؟', 'What would you like to do?')}</Txt>
      <Row wrap gap={8} style={{alignItems:'stretch'}}>
        {intents[activity].map(id => <Choice key={id} outlined accent={activityActions[activity]} selected={id === intent}
          style={choice}
          onPress={() => choose(id)} label={kinds[id]}/>)}
      </Row>
    </Stack>}
    {onlineGroup && <Txt size={14} color={c.muted}>{t('المعلن حلقات فردية. تأكّد من إمكانية تكوين مجموعة مع الإدارة.',
      'The published format is one to one. Ask the office whether groups are possible.')}</Txt>}
    {draft && activity === 'onsite' && draft.form.branch !== branch && <Txt size={14} color={c.amber}>
      {t('المسودة لفرع ', 'Draft branch · ') + branchName(t, draft.form.branch) + t('، ويمكن تغييره في الطلب.', '. You can change it in the form.')}
    </Txt>}
    {(activity==='online'||activity==='football') && <Txt size={14} weight="medium" color={activityColors[activity].ink}>
      {activity==='online'
        ? t('اسأل الإدارة عن السن المناسب والمواعيد المتاحة قبل التقديم.', 'Check age eligibility and availability with the office before applying.')
        : t('تأكّد من السن وساعة بداية التمرين مع الأكاديمية.', 'Ask the academy to confirm eligible ages and training times.')}
    </Txt>}
    {(activity==='online'||activity==='football')&&<Button icon={MessageCircle} accent="messages" compact variant="outline"
      label={activity==='football'?t('اسأل عن السن ووقت التمرين','Ask about age and training time'):t('استفسر عن الرسوم والمواعيد','Ask about fees and times')}
      onPress={()=>go('contact',{sub:activity==='football'?'football':intent==='group'?'onlineGroup':'online'})}/>}
    {demo && <Txt size={14} color={c.muted}>
      {t('يُحفظ على جهازك فقط، من غير إرسال أو حجز.','Saved on this device only. Nothing is sent or booked.')}
    </Txt>}
    {previous && <Button variant="soft" icon={CheckCircle2} label={t('عرض مرجع الطلب السابق', 'View previous request reference')}
      onPress={() => go('registered',{activity, id:previous})}/>}
    {draft && !draft.pending && <Txt color={activityColors[activity].ink} weight="medium" size={15}>
      {stageTitle(t,draft.stage ?? 'student')}
    </Txt>}
    <Button accent={activityActions[activity]} disabled={!!draft?.pending}
      label={draft?.pending ? t('جارٍ حفظ الطلب…', 'Saving request…') : draft ? t('أكمل المسودة', 'Resume draft') : previous ? t('بدء طلب جديد', 'Start another request') : action} onPress={start}
      trailing={ar ? ArrowLeft : ArrowRight} testID="catalog-start"/>
  </Stack>
}

function CampTransfer({p}: {p: CatalogProps}) {
  const {t, demo} = p
  const number = campDestination(demo)
  return <Stack gap={8} testID="camp-transfer">
    {number ? <>
      <CopyValue title={t('رقم التحويل لكامب صراط', 'Sirat camp transfer number')} value={number}
        label={t('نسخ رقم التحويل', 'Copy transfer number')} money
        success={t('تم نسخ الرقم. لم يُحوّل أي مبلغ.', 'Number copied. No money was transferred.')}
        manual={t('تعذّر النسخ. حدّد رقم التحويل وانسخه يدويًا.', 'Couldn’t copy. Select the transfer number and copy it manually.')}/>
      <Txt color={accents.money.ink} size={14}>{t('تأكّد من توافر مكان والمبلغ واسم المستلم مع إدارة صراط قبل التحويل.',
        'Confirm the place, amount and recipient name with Sirat before transferring money.')}</Txt>
    </> : <Stack gap={4} style={{padding:14, borderRadius:14, backgroundColor:accents.money.pale}}>
      <Txt heading weight="bold" color={accents.money.ink}>{t('سداد اشتراك صراط', 'Paying for Sirat')}</Txt>
      <Txt size={15}>{demo
        ? t('لا يوجد رقم تحويل في التجربة. لا تدفع أي مبلغ ولا تستخدم رقم التواصل للتحويل.',
          'No transfer number in the demo. Do not pay or transfer money to a contact number.')
        : t('لم يُنشر رقم التحويل. اسأل إدارة صراط عن الرقم المعتمد وتوافر مكان قبل الدفع. رقم التواصل للاستفسار فقط.',
          'No transfer number has been published. Ask Sirat to confirm the number and availability before paying. Contact numbers are for enquiries only.')}</Txt>
    </Stack>}
    <Links p={p} ids={['camp']}/>
  </Stack>
}

export function Program({p, activity}: {p: CatalogProps; activity: Activity}) {
  const {t, go} = p
  const {ar, compact, dir, width, fontScale} = useLayout()
  const choice = useChoiceStyle()
  const selection = programSelection(p.actor, p.demo, activity)
  const [{intent, branch}, choose] = useState(() => selection.read() ?? {intent:intents[activity][0],branch:'first' as Branch})
  const pick = (id: Intent, location: Branch) => {
    selection.remember(id, location)
    choose({intent:id,branch:location})
  }
  const info = describe(t, activity, branch)
  const title = programName(t, activity)
  const tone = activityColors[activity]
  const small = width < 640
  const split = width >= 810
  const terms = activity === 'online' && <Card>
    <Section title={t('قبل الاشتراك', 'Before you join')}/>
    <NoticeBox text={refundDifference(t)}/>
    <Button icon={BookOpen} variant="outline" label={t('اقرأ شروط الحلقات', 'Read lesson terms')} onPress={() => go('rules',{activity})}/>
  </Card>
  const compactSchedule = activity === 'online' || activity === 'football'
  const details: [LucideIcon,string][] = [[CalendarDays, info.timing], [Wallet, info.fee]]
  if (!compactSchedule) details.unshift([MapPin, info.location])
  return <Stack gap={compact ? 12 : 18}>
    <Card gap={5} style={{backgroundColor:tone.hero, borderColor:tone.hero, paddingVertical:compact ? 12 : 16}}>
      <Row gap={compact ? 5 : 16}>
        <Stack gap={6} style={{flex: 1}}>
          <Txt weight="bold" heading color={c.onNav} size={compact ? 22 : 29}>{title}</Txt>
          {!small && <Txt color={tone.onHero} size={17} style={{maxWidth:610, alignSelf:ar ? 'flex-end' : 'flex-start'}}>{info.lead}</Txt>}
        </Stack>
        {(!compact || fontScale <= 1.35) && <Illustration activity={activity} small={small} width={width < 360 ? 78 : small ? 102 : 170}/>}
      </Row>
      {small && <Txt color={tone.onHero} size={15}>{activity === 'onsite'
        ? t('خطة للطالب بعد تقييم القراءة والحفظ والتجويد.', 'A personal plan after a reading, memorisation and tajweed assessment.')
        : info.lead}</Txt>}
    </Card>
    <Split at={810} ratio={1.28} gap={compact ? 12 : 18}>
      <Stack gap={compact ? 12 : 16}>
        <Card gap={compactSchedule ? 10 : 12} style={compactSchedule && width<360 && {paddingVertical:12}}>
          {activity === 'onsite' && <Stack gap={6}>
            <Txt weight="medium">{t('اختر الفرع', 'Choose a branch')}</Txt>
            <Row wrap gap={8} style={{alignItems:'stretch'}}>
              {(['first','fifth'] as const).map(id => <Choice key={id} outlined accent={activityActions[activity]} selected={id === branch}
                style={choice} onPress={() => pick(intent,id)} label={branchName(t, id)}/>)}
            </Row>
          </Stack>}
          {!compactSchedule && <Section title={t('المواعيد والاشتراك', 'Schedule and fees')}/>}
          <Stack gap={9} testID="catalog-facts">
            {details.map(([Icon, text], index) => {
              const ink = Icon===Wallet ? accents.money : Icon===CalendarDays ? accents.dates : {ink:tone.ink,pale:tone.tint}
              return <Row key={index} gap={9} style={{alignItems:'flex-start'}}>
                <Stack style={{width:32,height:32,alignItems:'center',justifyContent:'center',backgroundColor:ink.pale,borderRadius:10}}>
                  <Icon size={18} color={ink.ink}/>
                </Stack>
                <Txt size={compact?15:16} style={{flex:1, paddingTop:3}} weight={Icon===Wallet?'bold':'medium'}>{text}</Txt>
              </Row>
            })}
          </Stack>
          <Line/>
          <Start p={p} activity={activity} branch={branch} intent={intent} choose={id => pick(id, branch)}/>
          {activity==='camp' && <CampTransfer p={p}/>}
        </Card>
        {!split && terms}
        <Card>
          <Section title={t('تفاصيل البرنامج', 'Programme details')}/>
          <Articles rows={info.facts}/>
        </Card>
      </Stack>
      <Stack>
        {split && terms}
        <Card>
          <Section title={t('تواصل مع الأكاديمية', 'Contact the academy')}
            subtitle={activity==='football' ? info.location : t('راجع التفاصيل قبل فتح أي رابط.', 'Review details before opening a link.')}/>
          <Links p={p} ids={contacts[activity]}/>
        </Card>
        <Stack gap={8} style={{flexDirection:dir, flexWrap:'wrap'}}>
          <Button icon={UserRound} variant="outline" label={p.demo?t('جرّب حساب ولي الأمر','Try the parent demo'):t('دخول ولي الأمر', 'Parent sign-in')} onPress={() => go('login', {role:'parent'})}/>
          <Button variant="text" label={t('كل البرامج', 'All programmes')} onPress={() => go('programs')}/>
        </Stack>
      </Stack>
    </Split>
    <Policies p={p}/>
  </Stack>
}

export function Registered({p, activity}: {p: CatalogProps; activity: Activity}) {
  const {t, route, demo, go} = p
  const snapshot = () => receivedRequest(p.actor, demo, activity, route.id)
  const accepted = useSyncExternalStore(subscribe, snapshot, snapshot)
  if (route.sub === 'whatsapp') return <HandoffScreen p={p} request={accepted}/>
  if (!accepted) return <Card gap={14} style={{maxWidth:710, alignSelf:'center', width:'100%'}}>
    <Section title={t('متابعة طلب الالتحاق', 'Track an application')}/>
    {route.id && <NoticeBox text={t('انتهت معاينة هذا الطلب. احتفظ بمرجع كل طلب قبل إغلاق الصفحة.',
      'This preview has expired. Copy each reference before leaving the page.')}/>}
    <Txt>{demo
      ? t('الطلبات التجريبية على هذا الجهاز فقط. اختر حساب «الإداري»، ثم «طلبات الالتحاق». ابحث بالمرجع أو باسم الطالب التجريبي إذا فقدت المرجع.',
        'Demo requests stay on this device. Choose Coordinator, then Registrations. Search by reference, or by the sample student’s name if you lost it.')
      : t('تواصل مع الإدارة على انفراد واذكر مرجع الطلب. لو فقدته، اطلب من الإدارة التحقّق من بيانات وليّ الأمر قبل البحث باسم الطالب.',
        'Contact the office privately with your reference. If you lost it, ask the office to verify the guardian’s details before looking up the student.')}</Txt>
    <NoticeBox text={t('حفاظًا على الخصوصية، لا يمكن البحث في سجلات الطلاب من حساب الزائر. لا داعي لتقديم طلب آخر.',
      'Visitors cannot search student records. You do not need to apply again.')}/>
    <Button label={demo ? t('اختيار حساب تجريبي', 'Choose a demo account') : t('تواصل مع الإدارة', 'Contact the office')}
      onPress={() => demo ? go('login') : go('contact',{sub:'general'})}/>
    <Button variant="outline" label={t('العودة للبرامج', 'Back to programmes')} onPress={() => go('programs')}/>
  </Card>
  return <Stack style={{maxWidth:710, alignSelf:'center', width:'100%'}}>
    <Card>
      <Row>
        <SymbolBox icon={CheckCircle2}/>
        <Txt size={21} weight="bold" heading>{demo ? t('حُفظ الطلب على جهازك', 'Saved on this device') : t('استلمنا طلبك', 'Request received')}</Txt>
      </Row>
      <Txt weight="medium" color={activityColors[activity].ink}>{programName(t, activity)}</Txt>
      <RequestReference key={accepted.id} reference={accepted.id} t={t}/>
      <Txt>{demo ? t('لم يُرسل طلب أو تُحجز حصة أو يُدفع مبلغ. للمتابعة على هذا الجهاز، انسخ المرجع واختر «الإداري»، ثم ابحث به في «طلبات الالتحاق».',
        'No request was sent, place booked or payment made. Copy the reference, choose Coordinator, then search for it in Registrations on this device.')
        : t('احتفظ بالمرجع للمتابعة مع الإدارة. يظل الطلب قيد المراجعة إلى أن تؤكّد الأكاديمية التفاصيل.',
          'Keep the reference for follow-up with the office. The request is pending review until the academy confirms the details.')}</Txt>
      {accepted && <Stack gap={6}>
        <Button icon={MessageCircle} testID="catalog-whatsapp-preview" variant="outline"
          label={t('معاينة الطلب لواتساب', 'Preview application for WhatsApp')}
          onPress={() => go('registered',{id:accepted.id,activity,sub:'whatsapp'})}/>
        <Txt size={14} color={accents.message.ink}>{demo
          ? t('معاينة فقط داخل التجربة. لن يُفتح واتساب.', 'Preview in this demo only. WhatsApp will stay closed.')
          : t('اختياري. ستراجع بيانات الطالب والرقم قبل فتح واتساب. لا تحتاج إلى تقديم الطلب مرة أخرى.',
            'Optional. Check the student details and recipient before opening WhatsApp. You do not need to reapply.')}</Txt>
      </Stack>}
      <Button label={t('العودة للبرامج', 'Back to programmes')} onPress={() => go('programs')}/>
      <Button label={demo ? t('اختيار حساب تجريبي', 'Choose a demo account') : t('دخول ولي الأمر', 'Parent sign-in')}
        variant="outline" onPress={() => demo ? go('login') : go('login',{role:'parent'})}/>
    </Card>
    <Card>
      <Section title={t('استفسار منفصل عبر واتساب', 'Separate WhatsApp enquiry')}
        subtitle={t('تُعرض مسودة عامة دون بيانات الطلب قبل فتح واتساب.', 'Preview a general message without application data before opening WhatsApp.')}/>
      <Links p={p} ids={[activity]}/>
    </Card>
  </Stack>
}
