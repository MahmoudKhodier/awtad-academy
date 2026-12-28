import { immediateRequest } from './withdrawal'
import type { Activity, Lang, Lesson, RequestType, Route, Subscription, T, Ticket } from '../core/types'
import { onlineHold } from '../core/attendance'
import { lessonStamp } from '../core/lessonTime'
import { digits, fullDate, timeLabel, uid } from '../core/time'
import { canonicalCode } from '../core/codes.ts'
import { advance, appointments, eligibleLessons, outdatedCalendar, plannedLessons, sameTime, startDates,
  type Appointment, type Calendar, type Move, type Now, type Plan } from './calendar'
import { compatibleSchedule, reasons, type Reason } from './weekly'
import { changeTerms } from './terms'
import { bookingIssue } from './booking'
import { familyScope, type Context, type Family } from './scope'

export type Action = Exclude<RequestType,'change'> | Move
export type TermAction = 'renew'|'pause'|'withdraw'
export type MoreTime = { lessonId:string; appointment?:Appointment }
type Selection = {
  more?:MoreTime[]; reason?:Reason
  lessonId:string; starts:string; duration:string; slotId?:string; appointment?:Appointment
}
export type Draft = Selection & {
  action:Action; termId:string; note:string; email:string; code:string; makeup:boolean; sender?:string
  instant?:boolean; receiptNow?:boolean
  selections?:Partial<Record<Move,Selection>>
}
export type Proposal = Omit<Ticket,'id'|'studentId'|'submittedBy'|'createdAt'|'status'>
export type Review = {requests:Proposal[]} | {issue:string; existing?:Ticket}
export const isTerm = (action:string):action is TermAction =>
  action==='renew' || action==='pause' || action==='withdraw'
export const isChange = (action:string):action is NonNullable<Ticket['changeType']> =>
  action==='temporary' || action==='permanent' || action==='duration' || action==='extra'
export const isLesson = (action:string) => isChange(action) || action==='makeup' || action==='excuse'

export function formAction({name,sub}:Route):Action|undefined {
  if (name==='change') return sub==='makeup' || (sub && isChange(sub)) ? sub : 'temporary'
  if (name==='email' || name==='link' || name==='excuse') return name
  if (name==='subscriptions' && sub && isTerm(sub)) return sub
  if (name!=='request' || !sub) return
  if (sub==='change') return 'temporary'
  if (isTerm(sub) || isChange(sub) || sub==='reactivate' || sub==='link' || sub==='email' || sub==='support' ||
    sub==='makeup' || sub==='excuse') return sub
}

export function applicable(term:Subscription, action:TermAction, day:string) {
  if (action==='renew') return true
  return term.end>=day && term.status!=='expired' && (action!=='pause'||term.status==='active')
}

export function actionName(t:T, action:Action|'change') {
  return {
    reactivate:t('طلب إعادة تفعيل الرابط','Request link reactivation'),
    excuse:t('اعتذار عن الحلقة','Absence excuse'), change:t('تغيير الموعد','Schedule change'),
    temporary:t('تغيير مؤقت لحلقة واحدة','One-off change'), permanent:t('تغيير دائم','Permanent change'),
    duration:t('تغيير مدة الحلقة','Change lesson length'), extra:t('إضافة حلقة أسبوعية','Extra weekly lesson'),
    makeup:t('تعويض حلقة','Make-up lesson'), link:t('ربط أخ أو أخت','Link a sibling'),
    email:t('تغيير بريد ولي الأمر','Change guardian email'), support:t('مراسلة الإدارة','Contact the office'),
    renew:t('تجديد الاشتراك','Renew subscription'), pause:t('إيقاف مؤقت','Pause subscription'),
    withdraw:t('الانسحاب','Withdraw'),
  }[action]
}

export function activityName(t:T, activity:Activity) {
  return {online:t('القرآن عن بُعد','Online Quran'), onsite:t('القرآن بالفرع','On-site Quran'),
    football:t('كرة القدم','Football'),camp:t('المعسكر','Camp'),course:t('الدورات','Courses'),nursery:t('الحضانة','Nursery')}[activity]
}

// Old renewals only identify the term in the generated subject. Never match
// a date in a guardian's note or guess between overlapping subscriptions.
export function termForRequest(ticket:Ticket, terms:Subscription[]) {
  const {kind,stopTerm} = ticket
  if (!isTerm(kind)) return
  const own = terms.filter(term=>term.studentId===ticket.studentId)
  if (stopTerm) return own.find(term=>term.id===stopTerm.id)
  const subject = ticket.message.split(/\r?\n/,1)[0]
  const languages:T[] = [ar=>ar,(_,en)=>en]
  const matches = own.filter(term=>languages.some(t=>
    subject===[actionName(t,kind),activityName(t,term.activity),term.start+' – '+term.end].join(' · ')))
  return matches.length===1 ? matches[0] : undefined
}

export function when(lang:Lang, l:Pick<Lesson,'date'|'time'>) {
  return fullDate(l.date,lang)+' · '+timeLabel(l.time,lang)
}

export function lessonTitle(lang:Lang, lesson:Lesson) {
  return (lang==='en' && lesson.titleEn) || lesson.title
}

export function initialDraft(p:Family, action:Action, now:Now):Draft {
  const {route:{id,sub,name}} = p
  const lessons = isLesson(action) ? eligibleLessons(p,action,now) : []
  const recommended = action==='temporary' || action==='permanent' ? lessons.find(l=>!advance(l,now).closed) : undefined
  const lessonId = action==='reactivate' ? onlineHold(p.data,p.child.id,p.actor)?.lessonId || '' : isLesson(action) || action==='support' ? id || (recommended ?? lessons[0])?.id || '' : ''
  const term = isTerm(action) ? (id ? p.terms.find(s=>s.id===id) : p.terms.find(s=>applicable(s,action,now.date))) : undefined
  const starts = isTerm(action) ? (action==='renew' ? '' : stopDates(term,now.date)[0] || '') : startDates(now.date)[0]
  return {action, note:'', email:'', code:'', makeup:action==='excuse' && sub==='makeup', lessonId, starts,
    duration:action==='duration' ? '' : String(p.lessons.find(l=>l.id===lessonId)?.duration ?? 30),
    termId:isTerm(action) ? id || term?.id || '' : '',
    slotId:name==='change' && sub && !isChange(sub) && sub!=='makeup' ? sub : undefined}
}

// An opening and its concrete date belong together. Switching away from a
// mode must neither discard a typed duration nor reuse another mode's slot.
export function switchMode(p:Calendar,d:Draft,move:Move,now:Now):Draft {
  if ((!isChange(d.action) && d.action!=='makeup') || move===d.action) return d
  const {lessonId,starts,duration,slotId,appointment,more,reason} = d
  const selections = {...d.selections,[d.action]:{lessonId,starts,duration,slotId,appointment,more,reason}}
  // Keep the lesson on screen even if the new action needs another step.
  // In particular, a future lesson needs an excuse before a make-up. Never
  // silently substitute a past absence just because it is already eligible.
  const selected = lessonId ? p.lessons.find(l=>l.id===lessonId) : eligibleLessons(p,move,now)[0]
  const choice = selections[move] ?? {lessonId:selected?.id || '',starts:startDates(now.date)[0],
    duration:move==='duration' ? '' : String(selected?.duration ?? 30),slotId:undefined,appointment:undefined}
  return {...d,action:move,selections,more:undefined,reason:undefined,...choice}
}

export function stopDates(term:Subscription|undefined, day:string) {
  if (term?.activity!=='online') return []
  // Keep the former month-start preference as the default. For a future
  // term neither choice should predate that term's start.
  const anchor = term.start>day ? term.start : day
  const dates = startDates(anchor)
  const first = term.start>day && term.start.endsWith('-01') ? term.start : dates.find(date=>date.endsWith('-01'))!
  return [first,dates.find(date=>date.endsWith('-15'))!]
}

export function planFor(d:Draft, lesson?:Lesson):Plan|undefined {
  if (!lesson) return
  const move = d.action==='excuse' && d.makeup ? 'makeup' : d.action
  if (move!=='makeup' && !isChange(move)) return
  const duration = move==='duration' || move==='extra' ? Number(digits(d.duration)) : lesson.duration
  return {lesson,move,duration,starts:move==='duration' || move==='extra' ? d.starts : '',slotId:d.slotId,instant:d.instant}
}

const canonical = (s:string) => s.normalize('NFKC').trim().toLowerCase()
const unsafe = (s:string) => /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e]/u.test(s)
const sensitive = (s:string) => /(?:\d[ -]?){13,19}|(?:\b(?:otp|password|passcode|pin|cvv|iban)\b|كلمة (?:المرور|السر)|الرقم السري|رمز التحقق|كود التأكيد)\s*(?:[:=]\s*\S{3,}|\d{3,})/iu.test(digits(s))

function checkAccount(p:Context & Calendar,d:Draft):Review {
  const {actor,data,t,tickets,child} = p
  if (d.action==='email') {
    const existing = tickets.find(r=>r.kind==='email' && r.status==='pending')
    if (existing) return {existing,issue:t('لديك طلب تغيير بريد قيد المراجعة.','An email change is already pending.')}
    const requestedEmail = d.email.trim()
    if (unsafe(requestedEmail) || requestedEmail.length>254 ||
      !/^[^\s@<>]+@[^\s@.<>]+(?:\.[^\s@.<>]+)+$/u.test(requestedEmail))
      return {issue:t('اكتب بريدًا صحيحًا لولي الأمر.','Enter a valid guardian email address.')}
    if (canonical(requestedEmail)===canonical(child.email))
      return {issue:t('هذا هو البريد الحالي. اكتب بريدًا جديدًا.','That is the current address. Enter a new one.')}
    return {requests:[{kind:'email',requestedEmail,message:t('أطلب تحديث بريد التواصل لهذا الطالب فقط.',
      'Please update the contact email for this student only.')}]}
  }
  const siblingCode = digits(d.code).normalize('NFKC').trim()
  if (!siblingCode || siblingCode.length>96 || /\s/.test(siblingCode) || unsafe(siblingCode))
    return {issue:t('اكتب رمز الطالب من دون مسافات.','Enter a student code without spaces.')}
  // Check only already linked children. Never look up or reveal the sibling.
  const key = canonicalCode(siblingCode)
  if (data.students.some(s=>actor.studentIds.includes(s.id) && canonicalCode(s.code)===key))
    return {issue:t('هذا الطالب مرتبط بحسابك بالفعل.','This student is already linked to your account.')}
  const existing = tickets.find(r=>r.kind==='link' && r.status==='pending' &&
    canonicalCode(r.siblingCode || '')===key)
  if (existing) return {existing,issue:t('طلب الربط لهذا الرمز قيد المراجعة.','A request for this code is pending.')}
  return {requests:[{kind:'link',siblingCode,message:t('أطلب ربط أخ أو أخت بحساب الأسرة بعد التحقق.',
    'Please link a sibling to this family account after verification.')}]}
}

function subscription(p:Context & Calendar,d:Draft,action:TermAction,now:Now):Review {
  const {t,terms,lang,child} = p
  const term = terms.find(s=>s.id===d.termId)
  if (term ? !applicable(term,action,now.date) : d.termId || action!=='renew' || terms.length)
    return {issue:t('راجع الاشتراك واختر مدة متاحة.','Check the subscription and select an eligible term.')}
  if (action==='withdraw' && term && d.starts==='immediate') return immediateRequest(p,term,d.note,now)
  const dates = action==='renew' ? [] : stopDates(term,now.date)
  if (dates.length && !dates.includes(d.starts))
    return {issue:t('اختر تاريخ توقف متاحًا.','Select an available stop date.')}
  // Keep the human-readable reference for older clients and undated requests.
  const reference = term ? term.start+' – '+term.end : ''
  const activity = term?.activity ?? child.activity
  const existing = p.tickets.find(r=>r.kind===action && r.status==='pending' &&
    (r.stopTerm ? r.stopTerm.id===term?.id : !reference || [activityName(ar=>ar,activity),activityName((_,en)=>en,activity)]
      .some(name=>r.message.includes(name+' · '+reference))))
  if (existing) return {existing,issue:t('الطلب لهذا الاشتراك قيد المراجعة.','This subscription request is pending.')}
  const subject = [actionName(t,action), activityName(t,term?.activity ?? child.activity), reference].filter(Boolean).join(' · ')
  const message = [subject, dates.length && t('تاريخ التوقف المطلوب · ','Preferred stop date · ')+fullDate(d.starts,lang),d.note.trim()]
    .filter(Boolean).join('\n')
  const stop = term && dates.length ? {starts:d.starts,stopTerm:{id:term.id,activity,start:term.start,end:term.end}} : {}
  return {requests:[{kind:action,message,...stop}]}
}

function schedule(p:Context & Calendar,d:Draft,lesson:Lesson,now:Now):Review {
  const {t,lang,tickets} = p
  const {action} = d
  const lessonId = lesson.id
  const notice = advance(lesson,now)
  const makeUp = action==='makeup'||(action==='excuse' && d.makeup)
  if (!eligibleLessons(p,action,now).some(l=>l.id===lessonId)) {
    if (action==='makeup' && eligibleLessons(p,'excuse',now).some(l=>l.id===lessonId))
      return {issue:t('أرسل الاعتذار مع طلب التعويض لهذه الحلقة أو اختر حلقة سابقة أو اعتذرت عنها.',
        'Send an excuse with the make-up request for this lesson, or choose a past or excused lesson.')}
    return {issue:t('الحلقة غير متاحة لهذا الطلب. اختر حلقة أخرى أو راجع الإدارة.',
      'This lesson is unavailable for this request. Choose another or contact the office.')}
  }
  if ((action==='temporary' || action==='permanent') && lesson.activity==='online') {
    const excuse=tickets.find(r=>r.lessonId===lessonId && r.kind==='excuse' && r.status==='approved')
    if (excuse) return {existing:excuse,issue:t('اعتُمد الاعتذار عن هذه الحلقة. يمكنك طلب تعويض أو اختيار حلقة أخرى.',
      'This lesson is already excused. You can request a make-up or choose another lesson.')}
  }
  if ((action==='temporary' || action==='permanent') && notice.closed)
    return {issue:t('بقي أقل من 6 ساعات. يمكنك الاعتذار عن الحلقة أو اختيار حلقة أخرى للتغيير.',
      'Less than 6 hours remain. Send an excuse or choose another lesson to change.')}
  const existing = tickets.find(r=>r.lessonId===lessonId && (
    (r.kind==='excuse' && action==='excuse' || r.kind==='makeup' && makeUp) &&
      (r.status==='approved' || r.status==='pending') ||
    r.kind==='change' && isChange(action) && r.status==='pending' && r.changeType===action))
  if (existing) return {existing,issue:t('لديك طلب مماثل لهذه الحلقة. راجع حالته أولًا.',
    'There is already a request for this lesson. Check its status first.')}
  const original = [lessonTitle(lang,lesson),when(lang,lesson),lesson.duration+t(' دقيقة',' min')].join(' · ')
  const note = d.note.trim()
  const requests:Proposal[] = []
  if (action==='excuse') {
    const sender=d.sender?.trim()
    if (sender && (sender.length>80 || unsafe(sender) || sensitive(sender) || /[\r\n]/.test(sender)))
      return {issue:t('راجع اسم مقدّم الاعتذار.','Check the name on the excuse.')}
    requests.push({kind:'excuse',lessonId,message:[original,sender && t('مقدّم الاعتذار · ','Submitted by · ')+sender,note].filter(Boolean).join('\n')})
  }
  const plan = planFor(d,lesson)
  if (!plan) return {requests}
  if (outdatedCalendar(p)) return {issue:t('تغيّر الجدول. افتح الإعدادات واختر «تحديث البيانات» ثم ارجع لمراجعة الموعد.',
    'The schedule changed. Open Settings, select Refresh records, then return to check the time.')}
  const {duration,move,starts} = plan
  if ((move==='duration'||move==='extra') && !startDates(now.date).includes(starts))
    return {issue:t('اختر تاريخ بدء جديدًا.','Choose a new start date.')}
  if (!Number.isInteger(duration) || duration<1 || duration>720 || (move==='duration' && duration===lesson.duration))
    return {issue:t('اختر مدة مختلفة بين دقيقة و720 دقيقة.','Choose a different length between 1 and 720 minutes.')}
  let planned:Lesson[]
  if (move==='duration') {
    planned = plannedLessons(p,plan,starts,lesson.time,now)
    if (!planned.length) return {issue:t('لا توجد سلسلة فردية تناسب المدة من هذا التاريخ. جرّب مدة أخرى أو تاريخ بدء لاحقًا.',
      'No individual series fits this length from that date. Try a different length or a later start date.')}
  } else {
    const choice = d.appointment
    if (!choice) return {issue:t('اختر موعدًا من جدول المعلم.','Choose a time from the teacher’s schedule.')}
    const found = appointments(p,plan,choice.date,1,now).find(a=>a.slotId===choice.slotId && sameTime(a,choice))
    if (!found) return {issue:t('لم يعد الموعد متاحًا. راجع الجدول واختر موعدًا آخر.',
      'That time is no longer available. Check the schedule and choose another.')}
    planned = plannedLessons(p,plan,found.date,found.time,now)
  }
  const first = planned[0]
  if (!first) return {issue:t('اختر موعدًا متاحًا.','Choose an available time.')}
  const recurring = move==='extra' || move==='permanent' || move==='duration'
  const effective = move==='permanent' ? [first.date,lesson.date].sort()[0] : starts
  const dates = recurring ? t('التواريخ المقترحة · ','Proposed dates · ')+planned.map(l=>fullDate(l.date,lang)).join(' · ') : ''
  const message = [original,dates,note].filter(Boolean).join('\n')
  if (message.length>4000) return {issue:t('اختصر الملاحظة أو راجع الإدارة لطول السلسلة.',
    'Shorten the note or contact the office about this long series.')}
  requests.push({kind:move==='makeup'?'makeup':'change', lessonId,message,
    ...(move==='extra' ? {requestedWeeks:planned.length} : {}),
    ...(move==='permanent' && d.reason ? {scheduleReason:d.reason} : {}),
    ...(move!=='makeup' ? {changeType:move} : {}), ...(effective ? {starts:effective} : {}),
    ...(move==='duration'||move==='extra' ? {duration} : {}), requestedDate:first.date, requestedTime:first.time})
  const proposal=requests[requests.length-1]
  const quote=changeTerms(p.data,p.child.id,proposal,now,!!d.instant,p.actor.bookingView)
  const stamp=lessonStamp(now)
  // The new request has no ID in the snapshot yet. Check visible facts here,
  // then let the server check the complete timetable before accepting it.
  if (quote==='invalid' || (quote?.amount && (!Number.isFinite(stamp) || bookingIssue(p.data,{
    ...proposal,id:'',studentId:p.child.id,submittedBy:p.actor.id,createdAt:new Date(stamp).toISOString(),
    status:'pending',booking:quote,
  },stamp)))) return {issue:t('لا يناسب الموعد والمدة جدول المعلم أو مدة الاشتراك. اختر وقتًا آخر أو راجع الإدارة.',
    'This time or length does not fit the teacher’s hours or your term. Try another option or contact the office.')}
  if (quote) proposal.booking=quote
  return {requests}
}

export function review(ctx:Context,d:Draft,now:Now):Review {
  const scope = familyScope(ctx)
  const {t,lang} = ctx
  if (!scope) return {issue:t('اختر طالبًا مرتبطًا بحساب الأسرة.','Select a student linked to your account.')}
  const p = {...ctx,...scope}
  if (d.action==='email' || d.action==='link') return checkAccount(p,d)
  if (d.note.length>2000 || unsafe(d.note) || sensitive(d.note))
    return {issue:t('اكتب نصًا مختصرًا دون كلمات مرور أو رموز تحقق أو بيانات دفع.',
      'Use a short message without passwords, verification codes or payment details.')}
  if (isTerm(d.action)) return subscription(p,d,d.action,now)
  const lesson = p.lessons.find(l=>l.id===d.lessonId)
  if (d.action==='reactivate') {
    const hold = onlineHold(p.data,p.child.id,p.actor)
    if (!lesson || !hold || hold.lessonId!==lesson.id) return {issue:t('لا يوجد إيقاف حالي لهذا الطالب.','This student has no current attendance hold.')}
    if (hold.pending) return {issue:t('طلب إعادة التفعيل قيد المراجعة.','A reactivation is already pending.'),
      existing:p.tickets.find(r=>r.kind==='reactivate' && r.status==='pending' && r.lessonId===lesson.id)}
    const message = [t('أطلب إعادة تفعيل رابط الحلقة بعد الغياب.','Please restore lesson access after the absences.'),
      when(lang,lesson), d.note.trim()].filter(Boolean).join('\n')
    return {requests:[{kind:'reactivate',lessonId:lesson.id,message}]}
  }
  if (d.action==='support' && (!d.lessonId || lesson)) {
    if (!d.note.trim()) return {issue:t('اكتب سؤالك للإدارة.','Enter your question for the office.')}
    const message = [lesson && lessonTitle(lang,lesson)+' · '+when(lang,lesson),d.note.trim()].filter(Boolean).join('\n')
    const existing = p.tickets.find(r=>r.kind==='support' && r.status==='pending' && r.message===message)
    if (existing) return {existing,issue:t('سؤالك قيد المراجعة.','Your question is already pending.')}
    return {requests:[{kind:'support',message,...(lesson ? {lessonId:lesson.id} : {})}]}
  }
  if (!lesson || !isLesson(d.action)) return {issue:t('اختر حلقة من جدول الطالب.','Choose a lesson from the student’s schedule.')}
  if (d.action==='permanent' && d.reason && !Object.hasOwn(reasons(t),d.reason))
    return {issue:t('اختر سبب التغيير.','Choose a reason for the change.')}
  if (!d.more?.length) return schedule(p,d,lesson,now)
  const permanent=d.action==='permanent'
  if (!permanent && ((d.action!=='duration' && d.action!=='extra') || d.more.length+(d.action==='extra'?1:0)>5))
    return {issue:t('اختر حتى ٥ حصص إضافية أسبوعيًا.','Choose up to five extra lessons per week.')}
  const onlyExtra=d.action==='duration' && Number(digits(d.duration))===lesson.duration
  const parts:Draft[] = onlyExtra ? [] : [d]
  for(const extra of d.more) parts.push({...d,more:undefined,action:permanent?'permanent':'extra',
    lessonId:permanent?extra.lessonId:lesson.id,slotId:undefined,appointment:extra.appointment})
  const requests:Proposal[]=[]
  for(const [index,part] of parts.entries()){
    const source=p.lessons.find(l=>l.id===part.lessonId)
    if (!source) return {issue:t('اختر الحصة الأصلية لكل موعد.','Choose the original lesson for each time.')}
    const result=schedule(p,part,source,now)
    if ('issue' in result) return {...result,issue:t('الموعد ','Time ')+(index+1)+' · '+result.issue}
    requests.push(...result.requests)
  }
  if (!compatibleSchedule(p,requests,now)) return {issue:t(
    'تتداخل المواعيد أو اخترت نفس الحلقة الأسبوعية مرتين. راجع كل مواعيد الطلب.',
    'Times overlap or a weekly series was selected twice. Review each time in the request.')}
  return {requests}
}

export function submission(ctx:Context, requests:Proposal[], ids:string[], stamp:string) {
  const scope = familyScope(ctx)
  if (!scope || ids.length!==requests.length || new Set(ids).size!==ids.length) return []
  const group = requests.length>1 && requests.every(r=>r.kind==='change') ? {batchId:ids[0]} : {}
  return requests.map((request,i)=>({collection:'tickets' as const, record:{...request,...group,id:ids[i],
    studentId:scope.child.id,submittedBy:ctx.actor.id,createdAt:stamp,status:'pending' as const}}))
}

export const newIds = (count=2,previous:string[]=[]) =>
  previous.length>=count ? previous : [...previous,...Array.from({length:count-previous.length},()=>uid('request'))]
