import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {AppState,BackHandler,Linking,Platform} from 'react-native'
import {Bell,BellOff,CalendarPlus,Download,Share2} from 'lucide-react-native'
import type {Academy,Actor,Lang,Lesson,ScreenProps,T} from '../core/types'
import {clockAt,fullDate,timeLabel} from '../core/time'
import {Button,c,Card,Choice,Line,NoticeBox,Row,Stack,Tag,Txt} from '../ui'
import {exportCalendar,scheduler} from './device'
import {activeTeacher,cairoInstant,calendarText,canView,eventTitle,leadMinutes,leadTime,reportTime,upcoming,type Slot} from './model'
import {maxAlerts,reportChoice,scopeOf,type Scheduler} from './scheduler'

const web=Platform.OS==='web'
type Shell={actor?:Actor|null;data?:Academy|null;demo:boolean;lang:Lang;ready?:boolean}

export function useLessonReminders({actor,data,lang,demo,ready=true}:Shell){
  useEffect(()=>{
    if(!scheduler||!ready||!actor||!data)return
    void scheduler.refresh({actor,data,lang,demo}).catch(()=>{})
    const sub=AppState.addEventListener('change',state=>{
      if(state==='active')void scheduler.reconcile()
    })
    return ()=>sub.remove()
  },[actor,data,lang,demo,ready])
}

export async function cancelLessonReminders(){
  await scheduler?.cancel()
}

function dateText(ms:number,lang:Lang){
  const {date,time}=clockAt(new Date(ms))
  return fullDate(date,lang)+' · '+timeLabel(time,lang)
}

type PanelProps={t:T;lang:Lang;slots:Slot[]}

type LocalProps={manager:Scheduler;scope:string;t:T;lang:Lang}&({reports:true}|{studentId:string;slots:Slot[]})
function LocalAlerts(props:LocalProps){
  const {manager,scope,t,lang}=props
  const reports='reports' in props
  const state=useSyncExternalStore(manager.subscribe,manager.getSnapshot,manager.getSnapshot)
  const [working,setWorking]=useState(false)
  const [settingsError,setSettingsError]=useState(false)
  if(!state||state.scope!==scope)return <Txt>{t('جارٍ التحقق من التذكيرات…','Checking reminders…')}</Txt>
  const enabled=state.enabled.includes(reports?reportChoice:props.studentId)
  const blocked=state.phase==='blocked',error=state.phase==='error'
  const next=reports?state.starts.find(at=>at>Date.now()):
    props.slots.find(s=>state.starts.includes(s.start)&&s.start-leadTime>Date.now())?.start
  async function update(retry=false){
    setWorking(true)
    setSettingsError(false)
    const target=reports?{reports:true as const}:{studentId:props.studentId}
    try{await manager.reconcile(retry?undefined:{scope,...target,enable:!enabled})}
    finally{setWorking(false)}
  }
  return <Stack gap={10}>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Txt weight="bold">{t('تذكير على هذا الجهاز','On this device')}</Txt>
      <Tag tone={error?'red':blocked&&enabled?'amber':enabled?'green':'gray'}
        label={error?t('تعذّر التحديث','Update failed'):blocked&&enabled?t('متوقف مؤقتًا','Paused'):enabled?t('مفعّل','On'):t('غير مفعّل','Off')}/>
    </Row>
    <Txt color={c.muted} size={15}>{reports?
      t('حسب آخر تحديث على هذا الجهاز. التنبيه بلا أسماء وقد يتأخر.','Uses the last update on this device. Alerts contain no names and may arrive late.'):
      t('تنبيه قبل الحصة بـ '+leadMinutes+' دقيقة دون اسم الطالب.','A reminder '+leadMinutes+' minutes before class, without the student’s name.')}</Txt>
    {error?<NoticeBox tone="error" text={t('تعذّر تحديث التذكيرات. راجع إعدادات الجهاز وأعد المحاولة.','Could not update reminders. Check device settings and try again.')}/>:
      blocked?<NoticeBox text={t('الإشعارات مغلقة. اسمح لأوتاد بعرضها من إعدادات الجهاز.','Notifications are blocked. Allow Awtad notifications in device settings.')}/>:
      enabled?<Txt accessibilityLiveRegion="polite" size={15} color={c.primary}>{next?
        t('التذكير التالي بتوقيت القاهرة','Next reminder in Cairo time')+' · '+dateText(reports?next:next-leadTime,lang):
        t('لا توجد تذكيرات قادمة الآن.','No reminders scheduled yet.')}</Txt>:null}
    {state.truncated&&enabled&&<Txt size={14} color={c.muted}>{t('نحجز أقرب '+maxAlerts+' تذكيرًا. افتح التطبيق لتحديثها.','Only the next '+maxAlerts+' reminders are scheduled. Reopen the app to update them.')}</Txt>}
    {settingsError&&<NoticeBox tone="error" text={t('افتح إعدادات الإشعارات من جهازك.','Open notification settings on your device.')}/>}
    {blocked&&<Button label={t('فتح الإعدادات','Open settings')} onPress={()=>{void Linking.openSettings().catch(()=>setSettingsError(true))}}/>}
    {error&&<Button disabled={working} label={t('إعادة المحاولة','Try again')} onPress={()=>update(true)}/>}
    {(!error||enabled)&&<Button icon={enabled?BellOff:Bell} variant={enabled||blocked?'outline':'primary'} disabled={working}
      label={working?t('جارٍ التحديث…','Updating…'):enabled?t('إيقاف التذكير','Turn off reminders'):t('تفعيل التذكير','Turn on reminders')} onPress={()=>update()}/>}
    {!reports&&<Line/>}
  </Stack>
}

// An open page can cross both the first 23:45 (including the autumn fold)
// and Cairo midnight. Recheck on resume as suspended timers may run late.
export function useReportDay(){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>
    function tick(){
      clearTimeout(timer)
      const at=Date.now()
      setNow(at)
      timer=setTimeout(tick,60_000-at%60_000)
    }
    tick()
    const sub=AppState.addEventListener('change',state=>{if(state==='active')tick()})
    return ()=>{clearTimeout(timer);sub.remove()}
  },[])
  const {date}=clockAt(new Date(now))
  const at=cairoInstant(date,reportTime)
  return {date,due:at!==undefined&&now>=at}
}

export function ReportReminders(p:ScreenProps){
  if(!activeTeacher(p))return null
  const {t,lang}=p
  return <Stack gap={10}>
    <Txt weight="bold" heading size={19}>{t('تذكير تقارير الحصص','Lesson report reminder')}</Txt>
    <Txt size={15}>{t('الساعة 11:45 مساءً بتوقيت القاهرة في أيام الحصص غير المكتملة فقط.','11:45 PM Cairo time, only on days with unfinished lessons.')}</Txt>
    {scheduler?<LocalAlerts key={scopeOf(p)} manager={scheduler} scope={scopeOf(p)} reports t={t} lang={lang}/>:
      <Txt color={c.muted} size={15}>{t('اترك هذه الصفحة مفتوحة ليظهر التذكير هنا. الموقع لا يرسل إشعارات.','Keep this page open to see the reminder here. This site does not send notifications.')}</Txt>}
  </Stack>
}

function Calendar({slots,t,lang,single,now,refresh}:PanelProps&{single:boolean;now:number;refresh:()=>void}){
  const [preview,setPreview]=useState<string>()
  const [alarm,setAlarm]=useState(false)
  const [result,setResult]=useState<'working'|'opened'|'error'|'expired'>()
  const locked=useRef(false)
  const version=JSON.stringify(slots)
  const open=preview===version
  const busy=result==='working'
  const changed=preview!==undefined&&!open
  const allowAlarm=slots.some(s=>s.start-leadTime>now)
  function close(){
    setPreview(undefined)
    setAlarm(false)
    setResult(undefined)
  }
  useEffect(()=>{
    if(!open||busy)return
    if(web){
      function escape(e:KeyboardEvent){
        if(e.key==='Escape'){e.preventDefault();close()}
      }
      window.addEventListener('keydown',escape,true)
      return ()=>window.removeEventListener('keydown',escape,true)
    }
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{close();return true})
    return ()=>sub.remove()
  },[open,busy])
  async function share(){
    if(locked.current||!open)return
    const at=Date.now()
    if(slots.some(s=>s.start<=at||alarm&&s.start-leadTime>now&&s.start-leadTime<=at)){
      close()
      setResult('expired')
      refresh()
      return
    }
    locked.current=true
    setResult('working')
    try{
      await exportCalendar(calendarText(slots,lang,alarm,at),t('تقويم أوتاد','Awtad calendar'))
      setResult('opened')
    }catch{setResult('error')}
    finally{locked.current=false}
  }
  const heading=t('تقويم الحصص','Lesson calendar')
  if(!slots.length)return single?null:<Txt color={c.muted}>{t('لا توجد حصص قادمة لإضافتها إلى التقويم.','No upcoming lessons to add to your calendar.')}</Txt>
  if(!open)return <Stack gap={10}>
    {!single&&<Txt weight="bold">{heading+' · '+slots.length}</Txt>}
    {!single&&<Txt size={15} color={c.muted}>{web?
      t('افتح الملف في التقويم لتلقي التذكيرات. الموقع لا يرسل إشعارات.','Open the file in your calendar for reminders. This site does not send alerts.'):
      t('أضف مواعيد الحصص القادمة إلى تقويمك.','Add upcoming lessons to your calendar.')}</Txt>}
    {(changed||result==='expired')&&<NoticeBox text={t('تغيّرت المواعيد. راجع المعاينة من جديد.','Times changed. Check the preview again.')}/>}
    <Button icon={CalendarPlus} variant={web&&!single?'primary':'outline'} disabled={busy}
      label={single?t('إضافة إلى التقويم','Add to calendar'):t('معاينة التقويم','Preview calendar')}
      onPress={()=>{setResult(undefined);setAlarm(false);setPreview(version);refresh()}}/>
  </Stack>
  return <Stack gap={12}>
    <Txt weight="bold" heading>{t('معاينة التقويم','Calendar preview')}</Txt>
    <Txt size={15}>{eventTitle(lang)+' · '+t('بتوقيت القاهرة','Cairo time')}</Txt>
    <Txt size={14} color={c.muted}>{t('المواعيد فقط دون أسماء أو روابط. الملف لا يتحدّث تلقائيًا.','Times only, without names or links. This file won’t update automatically.')}</Txt>
    {allowAlarm&&<Stack gap={6}>
      <Txt weight="medium" size={15}>{t('تذكير من التقويم','Calendar reminder')}</Txt>
      <Row wrap>
        <Choice disabled={busy} selected={!alarm} label={t('بدون','None')} onPress={()=>{setAlarm(false);setResult(undefined)}}/>
        <Choice disabled={busy} selected={alarm} label={t('قبلها بـ '+leadMinutes+' دقيقة',leadMinutes+' min before')} onPress={()=>{setAlarm(true);setResult(undefined)}}/>
      </Row>
    </Stack>}
    <Stack gap={6} style={{backgroundColor:c.pale,padding:12,borderRadius:12}}>
      {slots.map(s=><Txt key={s.lessonId} size={15}>
        {dateText(s.start,lang)+' · '+(s.end-s.start)/60_000+t(' د',' min')}
        {alarm&&s.start-leadTime<=now?t(' · بدون تذكير',' · No alert'):''}
      </Txt>)}
    </Stack>
    {result==='error'&&<NoticeBox tone="error" text={t('تعذّر فتح الملف. تحقق من وجود تطبيق تقويم وأعد المحاولة.','Could not open the file. Check for a calendar app and try again.')}/>}
    {result==='opened'&&<NoticeBox tone="success" text={web?
      t('افتح ملف awtad.ics من التنزيلات وأضفه إلى تقويمك.','Open awtad.ics in Downloads and add it to your calendar.'):
      t('راجع التقويم للتأكد من إضافة المواعيد.','Check your calendar to confirm the import.')}/>}
    <Button icon={web?Download:Share2} disabled={busy} onPress={share}
      label={busy?t('جارٍ تجهيز الملف…','Preparing file…'):web?t('تنزيل ملف التقويم','Download calendar'):t('مشاركة ملف التقويم','Share calendar file')}/>
    <Button variant="outline" disabled={busy} label={t('إغلاق المعاينة','Close preview')} onPress={close}/>
  </Stack>
}

function Panel({p,studentId,lessonId}:{p:ScreenProps;studentId:string;lessonId?:string}){
  const {actor,data,demo,lang,t}=p
  const [now,setNow]=useState(Date.now)
  const slots=useMemo(()=>upcoming({actor,data,demo,lang},studentId,now,lessonId),[actor,data,demo,lang,studentId,now,lessonId])
  const calendar=<Calendar {...{slots,t,lang,now}} single={lessonId!==undefined} refresh={()=>setNow(Date.now())}/>
  if(lessonId!==undefined)return calendar
  return <Card>
    <Txt heading weight="bold" size={19}>{t('تذكيرات الحصص','Lesson reminders')}
      {actor.studentIds.length>1&&p.student?' · '+(lang==='en'&&p.student.nameEn||p.student.name):''}</Txt>
    {scheduler&&<LocalAlerts {...{slots,t,lang,studentId}} manager={scheduler} scope={scopeOf(p)}/>}
    {calendar}
  </Card>
}

export function Reminders(p:ScreenProps){
  if(!p.student||!canView(p,p.student.id))return null
  return <Panel key={JSON.stringify([scopeOf(p),p.student.id,p.lang])} p={p} studentId={p.student.id}/>
}

export function LessonCalendar(p:ScreenProps&{lesson:Lesson}){
  if(!p.student||!canView(p,p.student.id)||!p.lesson.studentIds.includes(p.student.id))return null
  return <Panel key={JSON.stringify([scopeOf(p),p.student.id,p.lang,p.lesson.id])} p={p} studentId={p.student.id} lessonId={p.lesson.id}/>
}
