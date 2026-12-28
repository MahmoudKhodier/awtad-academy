import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Academy, Mutation, Route, ScreenProps, Ticket } from '../core/types'
import { createSeed, demoActor } from '../core/seed'
import { clockAt } from '../core/time'
import { eligibleChange } from '../finance/policy'
import { appointments, cutoff, eligibleLessons, firstDay, plannedLessons, startDates } from './calendar'
import { clearRequestDrafts, discard, draftFor, draftKey, draftsFor, remember, send, sourceOf } from './drafts'
import { applicable, formAction, initialDraft, planFor, review, stopDates, submission, switchMode, termForRequest, type Draft } from './model'
import { cancelTicket, familyScope, type Family } from './scope'

const at = new Date('2026-12-10T08:00:00Z')
const now = clockAt(at)
const first = 'ls-s1-2026-12-10'
const slotId = 'slot-t1-5'
function make(route:Route={name:'change',id:first}, data:Academy=createSeed(at), id='s1'):Family {
  const screen:ScreenProps = {
    actor:demoActor('parent',data),student:data.students.find(s=>s.id===id),data,route,lang:'en',demo:true,busy:false,
    t:(_,en)=>en,go(){},back(){},toast(){},selectStudent(){},save:async()=>true,
  }
  const scope = familyScope(screen)
  assert.ok(scope)
  return {...screen,...scope}
}
const draft = (p:Family) => initialDraft(p,formAction(p.route)!,now)
function candidate(p:Family,d:Draft) {
  const plan = planFor(d,p.lessons.find(l=>l.id===d.lessonId))
  assert.ok(plan)
  const start = firstDay(plan,now)
  const list = appointments(p,plan,start,7,now)
  assert.ok(list.length)
  return list[0]
}
function ready(p:Family,d:Draft) {
  const result = review(p,d,now)
  assert.ok('requests' in result,JSON.stringify(result))
  return result.requests
}
function blocked(p:Family,d:Draft) {
  const result = review(p,d,now)
  assert.ok('issue' in result,JSON.stringify(result))
  return result
}
function add(p:Family,d:Draft,id='test') {
  const batch = submission(p,ready(p,d),[id],at.toISOString())
  assert.equal(batch.length,1)
  p.data.tickets.push(batch[0].record)
  return batch[0].record
}

test('role, actor, child and ticket scope are all required even in demo data',()=>{
  const p = make()
  for (const role of ['teacher','visitor','coordinator','manager'] as const) {
    const other = {...p,actor:{...p.actor,role}}
    assert.equal(familyScope(other),undefined)
    assert.ok('issue' in review(other,draft(p),now))
  }
  assert.equal(familyScope({...p,actor:{...p.actor,id:''}}),undefined)
  assert.equal(familyScope({...p,student:p.data.students[3]}),undefined)
  assert.equal(familyScope({...p,student:undefined}),undefined)
  assert.equal(p.tickets.length,0)
  assert.ok(!p.lessons.some(l=>l.studentIds.includes('s2')))
  assert.deepEqual(p.terms.map(s=>s.studentId),['s1'])
  const others = ['s1','s2','s3'].map((studentId,i)=>({...p.data.tickets[0],id:'other'+i,
    studentId,submittedBy:i===0?'p2':'p1',message:'private'}))
  p.data.tickets.push(...others)
  for (const ticket of others) assert.equal(cancelTicket(p,ticket.id),undefined)
  assert.equal(familyScope(p)?.tickets.length,0)
  blocked(p,{...draft(p),action:'excuse',lessonId:'ls-s2-2026-12-11'})
  blocked(p,{...draft(p),action:'support',lessonId:'ls-s5-2026-12-10',note:'hello'})
  blocked(p,{...draft(p),action:'pause',termId:'sub-s2'})
})

test('six hours inclusive for free online moves, same-day excuses still accepted',()=>{
  const p = make(), d = draft(p)
  d.appointment = candidate(p,d)
  const lesson = p.lessons.find(l=>l.id===first)!
  assert.deepEqual(cutoff(lesson,6),{date:now.date,time:'11:00'})
  assert.deepEqual(cutoff({...lesson,time:'02:15'},6),{date:'2026-12-09',time:'20:15'})
  assert.deepEqual(cutoff(lesson,24),{date:'2026-12-09',time:'17:00'})
  const six = review(p,d,{...now,time:'11:00'})
  assert.ok('requests' in six)
  assert.doesNotMatch(six.requests[0].message,/12 hours|24 hours/)
  const inside = {...now,time:'11:01'}
  const late = review(p,d,inside)
  assert.ok('issue' in late && late.issue.includes('6 hours'))
  const permanent = {...d,action:'permanent' as const}
  assert.ok('requests' in review(p,permanent,{...now,time:'11:00'}))
  assert.ok('issue' in review(p,permanent,inside))
  assert.ok('requests' in review(p,{...d,action:'excuse'},inside))
  assert.ok('issue' in review(p,{...d,action:'excuse'},{...now,time:lesson.time}))
  lesson.activity='onsite'
  assert.ok('requests' in review(p,d,inside))
})

test('published slots become concrete times and stale, wrong-teacher and partial bookings are excluded',()=>{
  const p = make({name:'change',id:first,sub:slotId})
  const d = draft(p)
  d.appointment = candidate(p,d)
  const a = d.appointment
  assert.deepEqual(a,{slotId,date:'2026-12-11',time:'14:00'})
  const original = p.lessons.find(l=>l.id===first)!
  const slot = p.data.entries.find(e=>e.id===slotId)!
  const request = ready(p,d)[0]
  assert.equal(request.requestedDate,a.date)
  assert.equal(request.requestedTime,a.time)
  assert.equal(request.changeType,'temporary')
  for (const patch of [{slotId:'missing'},{date:'2026-12-12'},{time:'14:05'},{date:'2026-11-27'}]) {
    blocked(p,{...d,appointment:{...a,...patch}})
  }
  const booking = {...original,date:a.date,id:'other-lesson',studentIds:['s5'],time:'13:55'}
  p.data.lessons.push(booking)
  blocked(p,d)
  booking.time = '13:30'
  ready(p,d)
  booking.studentIds = ['s1']
  booking.teacherId = 't2'
  booking.time = '14:29'
  blocked(p,d)
  booking.status='cancelled'
  ready(p,d)
  slot.fields.active='0'
  blocked(p,d)
  slot.fields.active='1'
  slot.fields.duration='20'
  blocked(p,d)
  slot.fields.duration='30'
  slot.staffId='t2'
  blocked(p,d)
  slot.staffId='t1'
  p.teacher!.active=false
  blocked(p,d)
})

test('multi-hour openings respect prior-night bookings and student boundaries',()=>{
  const p = make({name:'change',id:first,sub:slotId})
  const d = draft(p)
  const slot = p.data.entries.find(e=>e.id===slotId)!
  slot.fields.time='00:00'
  slot.fields.duration='90'
  const l = p.lessons.find(l=>l.id===first)!
  p.data.lessons.push({...l,id:'midnight',time:'23:45',duration:45,studentIds:['s3']})
  const plan = planFor(d,l)!
  assert.deepEqual(appointments(p,plan,'2026-12-11',1,now).map(a=>a.time),['00:30','01:00'])
})

test('switching schedule actions preserves a typed duration and a separate concrete date per action',()=>{
  const p = make({name:'change',id:first,sub:slotId})
  const d = draft(p)
  d.appointment = candidate(p,d)
  const length = switchMode(p,d,'duration',now)
  assert.equal(length.slotId,undefined)
  assert.equal(length.appointment,undefined)
  length.duration='55'
  const one = switchMode(p,length,'temporary',now)
  assert.equal(one.slotId,slotId)
  assert.deepEqual(one.appointment,d.appointment)
  assert.equal(switchMode(p,one,'duration',now).duration,'55')
})

test('excuse alone or atomic pair, each independently cancellable only while pending',()=>{
  const p = make({name:'excuse',id:first})
  const d = draft(p)
  assert.deepEqual(ready(p,d).map(r=>r.kind),['excuse'])
  d.makeup=true
  blocked(p,d)
  d.appointment = candidate(p,d)
  const batch = submission(p,ready(p,d),['ex','mu'],at.toISOString())
  assert.deepEqual(batch.map(x=>x.record.kind),['excuse','makeup'])
  assert.equal(batch[1].record.requestedDate,d.appointment.date)
  assert.equal(batch[1].record.changeType,undefined)
  assert.equal(batch[0].record.requestedDate,undefined)
  for (const {record} of batch) {
    assert.equal(record.status,'pending')
    assert.equal(record.submittedBy,p.actor.id)
    assert.equal(record.lessonId,first)
    assert.equal(record.studentId,p.child.id)
    p.data.tickets.push(record)
  }
  assert.equal(blocked(p,d).existing?.id,'mu')
  const original = batch[0].record
  const cancel = cancelTicket(p,original.id,at.toISOString())
  assert.deepEqual(cancel?.record,{...original,status:'cancelled',handledAt:at.toISOString()})
  assert.equal(original.status,'pending')
  assert.equal(batch[1].record.status,'pending')
  for (const status of ['cancelled','approved','rejected'] as const) {
    const row:Ticket = original
    row.status = status
    assert.equal(cancelTicket(p,original.id),undefined)
  }
})

test('a standalone make-up uses a prior or excused lesson and adds a new booking',()=>{
  const p = make({name:'change',sub:'makeup'})
  const d = draft(p)
  assert.ok(p.data.evaluations.some(e=>e.lessonId===d.lessonId && e.attendance==='excused'))
  const a = candidate(p,d)
  const [record] = ready(p,{...d,appointment:a})
  assert.equal(record.kind,'makeup')
  assert.equal(record.changeType,undefined)
  blocked(p,{...d,lessonId:first,appointment:a})
  add(p,{...d,lessonId:first,action:'excuse'})
  const refreshed = make(p.route,p.data)
  assert.ok(eligibleLessons(refreshed,'makeup',now).some(l=>l.id===first))
})

test('permanent changes plan only the selected weekly series and reject later conflicts',()=>{
  const p = make({name:'change',id:first,sub:'permanent'})
  const d = draft(p)
  d.appointment = candidate(p,d)
  const [request] = ready(p,d)
  assert.equal(request.starts,now.date)
  assert.match(request.message,/11 Dec 2026 · 18 Dec 2026 · 25 Dec 2026/)
  const firstLesson = p.lessons.find(l=>l.id===first)!
  const plan = planFor(d,firstLesson)!
  const rows = plannedLessons(p,plan,d.appointment.date,d.appointment.time,now)
  assert.deepEqual(rows.map(l=>l.id),[first,'ls-s1-2026-12-17','ls-s1-2026-12-24'])
  p.data.lessons.push({...rows[1],id:'later',studentIds:['s4']})
  blocked(p,d)
})

test('mid-month and new-month starts handle month and year rollover, plus duration and weekly extras',()=>{
  assert.deepEqual(startDates('2028-02-15'),['2028-02-15','2028-03-01'])
  assert.deepEqual(startDates('2028-02-29'),['2028-03-01','2028-03-15'])
  assert.deepEqual(startDates('2026-12-31'),['2027-01-01','2027-01-15'])
  const p = make({name:'change',id:first,sub:'duration'})
  const d = draft(p)
  d.duration='٤٥'
  const [duration] = ready(p,d)
  assert.equal(duration.duration,45)
  assert.equal(duration.starts,'2026-12-15')
  assert.equal(duration.requestedDate,'2026-12-17')
  assert.match(duration.message,/17 Dec 2026 · 24 Dec 2026/)
  for (const invalid of ['0','30','-1','721','5.5','']) blocked(p,{...d,duration:invalid})
  blocked(p,{...d,starts:'2027-01-01'})
  const future = p.lessons.find(l=>l.date==='2026-12-17')!
  future.studentIds.push('s3')
  blocked(p,d)
  future.studentIds.pop()
  p.data.lessons.push({...future,id:'collision',studentIds:['s3'],time:'17:40'})
  blocked(p,d)
  d.action='extra'
  d.duration='30'
  d.starts='2027-01-01'
  d.appointment = candidate(p,d)
  const extra = add(p,d)
  assert.equal(extra.requestedDate,'2027-01-01')
  assert.equal(extra.duration,30)
  assert.match(extra.message,/29 Jan 2027/)
  assert.equal(eligibleChange(extra,p.actor.id,p.child.id),true)
  assert.equal(eligibleChange({...extra,changeType:'temporary'},p.actor.id,p.child.id),false)
})

test('contact details and sibling requests use dedicated fields without changing accounts or exposing matches',()=>{
  const p = make({name:'email'})
  const d = draft(p)
  for (const email of ['bad','foo@bar','family@EXAMPLE.invalid','a\nb@c.de']) blocked(p,{...d,email})
  const email = add(p,{...d,email:' family2@example.test '})
  assert.equal(email.requestedEmail,'family2@example.test')
  assert.equal(p.child.email,'family@example.invalid')
  assert.equal(blocked(p,{...d,email:'next@example.test'}).existing?.id,email.id)
  const link = {...d,action:'link' as const}
  p.data.students.find(s=>s.id==='s2')!.code='۸١٠٢٠٢'
  for (const code of ['','810201','٨١٠٢٠٢','A B','a'.repeat(97)]) blocked(p,{...link,code})
  const sibling = add(p,{...link,code:' ٨١٠٢٠٣ '},'link')
  assert.equal(sibling.siblingCode,'810203')
  assert.equal(sibling.linkedStudentId,undefined)
  assert.equal(sibling.message.includes('Selim'),false)
  sibling.siblingCode='٨۱٠٢٠٣'
  assert.equal(blocked(p,{...link,code:'810203'}).existing?.id,sibling.id)
  assert.equal(ready(p,{...link,code:'UNKNOWN'})[0].message,sibling.message)
})

test('online pauses and withdrawals preserve the exact term and accept the 1st or 15th as a preference',()=>{
  for (const sub of ['pause','withdraw','renew'] as const) {
    const p = make({name:'request',id:'sub-s1',sub})
    const d = draft(p)
    const term = p.terms[0]
    assert.deepEqual(stopDates(term,now.date),['2027-01-01','2026-12-15'])
    if (sub!=='renew') {
      for (const starts of stopDates(term,now.date)) {
        const [proposal] = ready(p,{...d,starts})
        assert.equal(proposal.starts,starts)
        assert.deepEqual(proposal.stopTerm,{id:term.id,activity:term.activity,start:term.start,end:term.end})
        assert.ok(proposal.message.includes('Online Quran · '+term.start+' – '+term.end))
        assert.match(proposal.message,/Preferred stop date · (1 Jan 2027|15 Dec 2026)/)
      }
      for (const starts of ['','2026-12-01','2026-12-16','2026-12-31']) blocked(p,{...d,starts})
    } else {
      assert.equal(d.starts,'')
      const [renewal] = ready(p,{...d,starts:'2026-12-15'})
      assert.equal(renewal.starts,undefined)
      assert.equal(renewal.stopTerm,undefined)
      assert.doesNotMatch(renewal.message,/Preferred stop date/)
    }
    const row = add(p,d)
    assert.equal(row.kind,sub)
    assert.equal(row.starts,sub==='renew'?undefined:'2027-01-01')
    assert.ok(row.message.includes(term.start+' – '+term.end))
    assert.equal(term.status,'active')
    assert.equal(blocked(p,d).existing?.id,row.id)
    assert.equal(applicable({...term,status:'paused'},sub,now.date),sub!=='pause')
    assert.equal(applicable({...term,status:'expired'},sub,now.date),sub==='renew')
  }
  const data = createSeed(at)
  data.subscriptions=[]
  const p = make({name:'request',sub:'renew'},data)
  assert.equal(ready(p,draft(p))[0].kind,'renew')
  blocked(p,{...draft(p),action:'pause'})
})

test('subscription links use the exact term or a unique bilingual subject, ignoring notes and sibling records',()=>{
  for (const lang of ['ar','en'] as const) {
    const p=make({name:'request',id:'sub-s1',sub:'renew'})
    p.lang=lang
    p.t=(ar,en)=>lang==='ar'?ar:en
    const term=p.terms[0]
    const request=add(p,draft(p))
    const sibling={...term,id:'other-child',studentId:'s2'}
    const duplicate={...term,id:'duplicate'}
    assert.equal(termForRequest(request,[sibling,term]),term)
    assert.equal(termForRequest(request,[sibling]),undefined)
    assert.equal(termForRequest(request,[term,duplicate]),undefined)
    assert.equal(termForRequest({...request,message:'No term\n'+request.message},[term]),undefined)
    assert.equal(termForRequest({...request,message:'Note about '+request.message},[term]),undefined)
    assert.equal(termForRequest({...request,message:request.message+'\r\nMore details'},[term]),term)
    assert.equal(termForRequest({...request,kind:'pause',stopTerm:term},[duplicate,term]),term)
    assert.equal(termForRequest({...request,kind:'pause',stopTerm:sibling},[sibling,term]),undefined)
  }
})

test('stop dates roll forward in Cairo, respect a future term, and never apply online rules to other programs',()=>{
  const p = make({name:'request',sub:'withdraw',id:'sub-s1'})
  const term = p.terms[0]
  assert.deepEqual(stopDates(term,'2026-12-15'),['2027-01-01','2026-12-15'])
  assert.deepEqual(stopDates(term,'2026-12-16'),['2027-01-01','2027-01-15'])
  assert.deepEqual(stopDates(term,'2028-02-29'),['2028-03-01','2028-03-15'])
  const old = {...draft(p),starts:'2026-12-15',note:'Please keep the term on this request.'}
  assert.ok('issue' in review(p,old,{date:'2026-12-16',time:'00:00'}))
  assert.ok('requests' in review(p,{...old,starts:'2027-01-15'},{date:'2026-12-16',time:'00:00'}))
  const later = {...term,id:'sub-later',start:'2027-02-01',end:'2027-03-31'}
  assert.deepEqual(stopDates(later,now.date),['2027-02-01','2027-02-15'])
  assert.deepEqual(stopDates({...later,start:'2027-02-17'},now.date),['2027-03-01','2027-03-15'])
  p.data.subscriptions.push(later)
  const [future] = ready(p,{...old,termId:later.id,starts:'2027-02-15'})
  assert.ok(future.message.includes(later.start+' – '+later.end))
  assert.ok(!future.message.includes(term.start+' – '+term.end))
  term.activity='onsite'
  assert.deepEqual(stopDates(term,now.date),[])
  const [onsite] = ready(p,old)
  assert.equal(onsite.starts,undefined)
  assert.equal(onsite.stopTerm,undefined)
  assert.doesNotMatch(onsite.message,/Preferred stop date/)
})

test('scope-specific drafts survive save failures, stale inputs and double taps, and clear on success',async t=>{
  t.after(clearRequestDrafts)
  const p = make({name:'request',sub:'support'})
  const key = draftKey(p)
  const d = draft(p)
  for (const note of ['','   ','password: EXAMPLE','1234 5678 9012 3456','أ'.repeat(2001)]) blocked(p,{...d,note})
  d.note='Please call about scheduling.'
  const preview = review(p,d,now)
  remember(p,d)
  assert.equal(draftsFor(make({name:'request'},p.data)).length,1)
  assert.equal(draftsFor(make(p.route,p.data,'s2')).length,0)
  assert.equal(draftsFor({...p,actor:{...p.actor,id:'p2'}}).length,0)
  assert.equal(draftsFor({...p,demo:false}).length,0)
  const saved:Mutation[][] = []
  p.save=async changes=>{saved.push(changes);throw new Error('offline')}
  assert.equal(await send(p,d,preview,at),undefined)
  assert.equal(draftFor(key)?.form.note,d.note)
  assert.equal(draftFor(key)?.failed,true)
  let done!:(answer:boolean)=>void
  p.save=changes=>{saved.push(changes);return new Promise(resolve=>{done=resolve})}
  const pending = send(p,d,preview,at)
  assert.equal(draftFor(key)?.pending,true)
  assert.equal(await send(p,d,preview,at),undefined)
  discard(key)
  assert.equal(draftFor(key)?.pending,true)
  done(true)
  assert.deepEqual(await pending,[saved[0][0].record.id])
  assert.equal(saved.length,2)
  assert.deepEqual(saved[0],saved[1])
  assert.equal(draftFor(key),undefined)
})

test('draft never silently changes the lesson and revalidates notice when a suspended screen resumes',async t=>{
  t.after(clearRequestDrafts)
  const p = make()
  const d = draft(p)
  d.appointment = candidate(p,d)
  remember(p,d)
  const preview = review(p,d,now)
  let count=0
  p.save=async()=>{count++;return true}
  await send(p,d,preview,new Date('2026-12-10T09:01:00Z'))
  assert.equal(count,0)
  assert.equal(draftFor(draftKey(p))?.changed,true)
  const l = p.lessons.find(l=>l.id===first)!
  l.time='17:15'
  assert.notEqual(sourceOf(p,d),draftFor(draftKey(p))?.source)
  await send(p,d,review(p,d,now),at)
  assert.equal(count,0)
  remember(p,d,true)
  assert.equal((await send(p,d,review(p,d,now),at))?.length,1)
  assert.equal(count,1)
})
