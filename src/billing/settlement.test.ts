import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {applyBatch} from '../core/records'
import {createSeed, demoActor, emptyAcademy} from '../core/seed'
import type {Academy, Actor, Entry, Lang, Lesson, Mutation, ScreenProps, Subscription, Ticket} from '../core/types'
import {monthTotals} from '../finance/totals'
import {withBookingView} from '../requests/booking'
import {familyScope} from '../requests/scope'
import {lessonTermHoldFor} from './access'
import {maintenance, plans, renewalChange, tuitionEntry} from './model'
import {moveCoverageNote, paidMoveSeats, receiptMoveImpact, termMoveImpact} from './settlement'

const at=new Date('2026-06-12T09:00Z'), stamp=at.toISOString()
const midnight=new Date('2026-06-30T21:00Z')
const day='2026-06-12', july='2026-07-01'
const term:Subscription={id:'june',studentId:'s1',activity:'online',start:'2026-06-01',end:'2026-06-30',
  sessions:8,status:'active'}
function fixture():Academy {
  const {students,people}=createSeed(at)
  const lesson:Lesson={id:'moved',studentIds:['s1'],teacherId:'t1',title:'Reading',titleEn:'Reading',
    status:'scheduled',activity:'online',date:july,time:'09:00',duration:30}
  const ticket:Ticket={id:'private-change',kind:'change',changeType:'permanent',status:'approved',createdAt:stamp,
    handledAt:stamp,submittedBy:'p1',studentId:'s1',lessonId:lesson.id,requestedDate:july,requestedTime:'09:00',
    message:'private-message',response:'private-reply',appliedLessonIds:['moved','later'],
    booking:{kind:'paid',termId:term.id,teacherId:'t1',minutes:30,sessions:8,sourceDate:term.end,sourceTime:'10:00',
      start:term.start,end:term.end,amount:'4000',currency:'EGP',sources:[
        {id:'moved',date:term.end,time:'10:00',duration:30},
        {id:'skipped',date:'2026-07-07',time:'10:00',duration:30},
        {id:'later',date:'2026-07-14',time:'10:00',duration:30}]}}
  const receipt:Entry={id:'private-proof',studentId:'s1',kind:'receipt',authorId:'p1',createdAt:stamp,
    fields:{purpose:'change',changeId:ticket.id,currency:'EGP',month:'2026-06',amount:'4000',
      status:'approved',attachment:'data:application/pdf;base64,JVBERi0='}}
  return {...emptyAcademy(),people,students,subscriptions:[{...term}],tickets:[ticket],
    lessons:[lesson,{...lesson,id:'skipped',date:'2026-07-07',time:'10:00'},{...lesson,id:'later',date:'2026-07-15'}],
    entries:[tuitionEntry(term,{mode:'current',amount:'10000',currency:'EGP',cadence:'month'},'m1',stamp),receipt]}
}
const parent=(data:Academy)=>demoActor('parent',data)
const plan=(data:Academy)=>plans(data,'s1')[0]
const toggle=(data:Academy)=>applyBatch(data,[renewalChange(data,parent(data),plan(data),at)!])
const impact=(data:Academy,actor=parent(data),date=day)=>termMoveImpact(data,actor,plan(data),date)
const receipt=(data:Academy,actor=parent(data),date=day)=>receiptMoveImpact(data,actor,data.entries[1],date)

function pendingFixture() {
  const data=fixture(),ticket=data.tickets[0]
  ticket.status='pending'
  ticket.starts=term.end
  ticket.requestedDate='2026-07-02'
  delete ticket.appliedLessonIds
  delete ticket.handledAt
  delete ticket.response
  data.lessons=ticket.booking!.sources!.map(source=>({...data.lessons[0],...source}))
  return data
}
const otherGuardian=(data:Academy,now=at)=>withBookingView({...parent(data),id:'p2',studentIds:['s1']},data,now)
const familyCopy=(data:Academy)=>({...data,tickets:[],entries:data.entries.filter(e=>e.kind!=='receipt')})

test('another guardian sees only an affected term until the paid proposal is applied or declined',()=>{
  const data=pendingFixture(),other=otherGuardian(data)
  const expected={dates:[],review:false,pendingChange:true,undoBefore:july}
  assert.deepEqual(other.bookingView?.pendingPaidMoveTerms,[term.id])
  assert.equal(other.bookingView?.paidMoves,undefined)
  assert.doesNotMatch(JSON.stringify(other.bookingView),/private|p1|4000|EGP|attachment|2026-07-0[29]|2026-07-16|09:00|T09:00/)
  assert.deepEqual(impact(familyCopy(data),other),expected)
  assert.deepEqual(impact(data,{...parent(data),id:'p2'}),expected)
  assert.deepEqual(impact(data)?.dates,['2026-07-02','2026-07-09','2026-07-16'])
  assert.equal(withBookingView(parent(data),data,at).bookingView?.pendingPaidMoveTerms,undefined)
  assert.equal(impact(familyCopy(data),{...other,studentIds:['s2']}),undefined)
  assert.equal(withBookingView({...other,studentIds:['s2']},data,at).bookingView?.pendingPaidMoveTerms,undefined)
  assert.equal(withBookingView(demoActor('teacher',data),data,at).bookingView,undefined)
  const stopped=toggle(data),stoppedActor=otherGuardian(stopped)
  assert.deepEqual(impact(familyCopy(stopped),stoppedActor),expected)
  assert.equal(impact(familyCopy(stopped),other),undefined)
  const ended=applyBatch(stopped,maintenance(stopped,midnight))
  assert.deepEqual(impact(familyCopy(ended),otherGuardian(ended,midnight),july),{...expected,undoBefore:undefined})
  const restored=toggle(stopped)
  assert.deepEqual(impact(familyCopy(restored),otherGuardian(restored)),expected)
  const declined=applyBatch(stopped,[{collection:'tickets',record:{...data.tickets[0],status:'rejected'}}])
  assert.equal(impact(familyCopy(declined),otherGuardian(declined)),undefined)
  assert.equal(impact(familyCopy(declined),stoppedActor),undefined)
  assert.equal(monthTotals(declined.entries,'2026-06','EGP').changes,4000n)
  const applied=fixture()
  assert.equal(otherGuardian(applied).bookingView?.pendingPaidMoveTerms,undefined)
  assert.deepEqual(impact(familyCopy(applied),otherGuardian(applied))?.dates,[july,'2026-07-15'])
})

test('private warnings require matching approved proof and track uncovered dates, including later weeks',()=>{
  const data=pendingFixture(),proof=data.entries[1]
  const visible=(state:Academy)=>otherGuardian(state).bookingView?.pendingPaidMoveTerms
  for (const fields of [{status:'pending'},{status:'rejected'},{changeId:'other'},{currency:'USD'},{amount:'3999'}] as Entry['fields'][])
    assert.equal(visible({...data,entries:[data.entries[0],{...proof,fields:{...proof.fields,...fields}}]}),undefined)
  assert.equal(visible({...data,entries:[data.entries[0],{...proof,authorId:'other'}]}),undefined)
  assert.equal(visible(familyCopy(data)),undefined)
  const alternative={...term,id:'replacement',start:july,end:'2026-07-15'}
  const stopped=applyBatch(toggle(data),[{collection:'subscriptions',record:alternative}])
  assert.deepEqual(visible(stopped),[term.id])
  assert.deepEqual(impact(familyCopy(stopped),otherGuardian(stopped)),{dates:[],review:false,pendingChange:true,undoBefore:undefined})
  alternative.end='2026-07-16'
  assert.equal(visible(stopped),undefined)
  assert.equal(impact(familyCopy(stopped),otherGuardian(stopped)),undefined)
  alternative.status='paused'
  assert.deepEqual(visible(stopped),[term.id])
  data.tickets[0].requestedDate='2026-06-29'
  data.tickets[0].starts='2026-06-29'
  assert.deepEqual(visible(data),[term.id])
  data.tickets[0].booking!.sources!.length=1
  assert.equal(visible(data),undefined)
  delete data.tickets[0].booking!.sources
  assert.deepEqual(visible(data),[term.id])
  assert.deepEqual(impact(data)?.dates,['2026-07-06','2026-07-13'])
  assert.deepEqual(impact(familyCopy(data),otherGuardian(data))?.dates,[])
})

test('the actual paid subset follows access, undo and Cairo expiry without moving money',()=>{
  const data=fixture(),original=structuredClone(data)
  const expected={dates:[july,'2026-07-15'],review:false,undoBefore:july}
  assert.deepEqual(impact(data),expected)
  assert.equal(receipt(data),undefined)
  assert.deepEqual(data,original)
  const stopped=toggle(data)
  assert.deepEqual(impact(stopped),expected)
  assert.deepEqual(receipt(stopped),expected)
  assert.equal(lessonTermHoldFor(stopped,'s1')(stopped.lessons[0]),'stopped')
  const restored=toggle(stopped)
  assert.equal(receipt(restored),undefined)
  assert.equal(lessonTermHoldFor(restored,'s1')(restored.lessons[0]),undefined)
  const ended=applyBatch(stopped,maintenance(stopped,midnight))
  assert.equal(renewalChange(ended,parent(ended),plan(ended),midnight),undefined)
  assert.equal(lessonTermHoldFor(ended,'s1')(ended.lessons[0]),'expired')
  for (const state of [stopped,ended]) {
    assert.deepEqual(impact(state,parent(state),july),{...expected,undoBefore:undefined})
    assert.deepEqual(receipt(state,demoActor('manager',state),july),{...expected,undoBefore:undefined})
  }
  for (const state of [data,stopped,restored,ended]) {
    assert.deepEqual(state.entries[1],original.entries[1])
    assert.deepEqual(state.lessons,original.lessons)
    assert.deepEqual(state.tickets,original.tickets)
    assert.equal(monthTotals(state.entries,'2026-06','EGP').changes,4000n)
  }
})

test('each replacement covers only the right child, activity and active dates, including later office edits',()=>{
  const data=toggle(fixture())
  const manual={...term,id:'manual',start:july,end:'2026-07-14'}
  data.subscriptions.push(manual)
  assert.deepEqual(impact(data)?.dates,['2026-07-15'])
  assert.equal(impact(data)?.undoBefore,undefined)
  assert.deepEqual(receipt(data)?.dates,['2026-07-15'])
  for (const patch of [{status:'paused'},{status:'expired'},{studentId:'s2'},{activity:'onsite'}] as Partial<Subscription>[]) {
    assert.deepEqual(impact({...data,subscriptions:[term,{...manual,...patch}]})?.dates,[july,'2026-07-15'])
  }
  data.lessons[2].date='2026-07-12'
  assert.equal(impact(data),undefined)
  assert.equal(receipt(data),undefined)
  data.lessons[2].date='2026-07-19'
  assert.deepEqual(receipt(data)?.dates,['2026-07-19'])
  manual.end='2026-07-31'
  assert.equal(receipt(data),undefined)
})

test('another guardian gets only linked scheduled seats for the current revision, with no private request or payment',()=>{
  const data=toggle(fixture())
  const other={...parent(data),id:'p2',studentIds:['s1']}
  const actor=withBookingView(other,data,at)
  const filtered={...data,tickets:[],entries:[data.entries[0]]}
  assert.deepEqual(actor.bookingView?.paidMoves,[{studentId:'s1',lessonId:'moved'},{studentId:'s1',lessonId:'later'}])
  assert.doesNotMatch(JSON.stringify(actor.bookingView),/private|p1|4000|EGP|attachment/)
  assert.deepEqual(impact(filtered,actor)?.dates,[july,'2026-07-15'])
  assert.equal(receipt(data,actor),undefined)
  assert.equal(impact({...filtered,revision:filtered.revision+1},actor),undefined)
  assert.equal(impact(filtered,{...actor,studentIds:['s2']}),undefined)
  assert.equal(impact(data,demoActor('teacher',data)),undefined)
  assert.equal(impact(data,{...actor,role:'coordinator',branchScope:'other'}),undefined)
  assert.deepEqual(paidMoveSeats(data,['s2']),[])
  filtered.lessons=filtered.lessons.map(l=>({...l,studentIds:['s2']}))
  assert.equal(impact(filtered,actor),undefined)
})

test('a half-month replacement cannot restore an earlier uncovered date when its own stop is undone',()=>{
  const stopped=toggle(fixture())
  const data=applyBatch(stopped,maintenance(stopped,midnight))
  const half={...term,id:'july-second-half',start:'2026-07-15',end:'2026-07-31'}
  const price=tuitionEntry(half,{mode:'current',amount:'5500',currency:'EGP',cadence:'half'},'m1',midnight.toISOString())
  price.fields.renew='0'
  data.subscriptions.push(half)
  data.entries.push(price)
  data.lessons[2].date='2026-08-05'
  const family=parent(data), second=plans(data,'s1')[1]
  assert.deepEqual(impact(data,family,july)?.dates,[july])
  assert.deepEqual(termMoveImpact(data,family,second,july)?.dates,['2026-08-05'])
  assert.deepEqual(receipt(data,family,july),{dates:[july,'2026-08-05'],review:false,
    undoBefore:'2026-08-01',undoDates:['2026-08-05']})
  const restored=applyBatch(data,[renewalChange(data,family,second,midnight)!])
  assert.deepEqual(receipt(restored,family,july),{dates:[july],review:false,undoBefore:undefined})
  half.status='paused'
  assert.deepEqual(receipt(restored,family,july)?.dates,[july,'2026-08-05'])
})

test('quotes show later weekly dates, approvals without a stored subset use only the legacy anchor',()=>{
  const data=fixture(),ticket=data.tickets[0]
  const en=(_:string,text:string)=>text
  assert.match(moveCoverageNote(ticket,'en',en)!,/1 Jul 2026, 8 Jul 2026, 15 Jul 2026/)
  assert.match(moveCoverageNote(ticket,'ar',ar=>ar)!,/يلزم اشتراك سارٍ.*يوليو/)
  ticket.status='pending'
  assert.deepEqual(impact(data)?.dates,[july,'2026-07-08','2026-07-15'])
  assert.deepEqual(paidMoveSeats(data,['s1']),[])
  ticket.status='approved'
  delete ticket.appliedLessonIds
  delete ticket.booking!.sources
  assert.deepEqual(impact(data)?.dates,[july])
  delete ticket.booking
  delete data.entries[1].fields.attachment
  assert.deepEqual(impact(data)?.dates,[july])
  assert.deepEqual(receipt(toggle(data))?.dates,[july])
  data.lessons[0].status='complete'
  assert.equal(impact(data),undefined)
  data.lessons[0].status='cancelled'
  assert.equal(impact(data),undefined)
  data.lessons=[]
  assert.deepEqual(impact(data),{dates:[],review:true,undoBefore:july})
  assert.deepEqual(paidMoveSeats(data,['s1']),[])
})

test('a quote alone, unrelated proof and an unchanged final day do not trigger paid warnings',()=>{
  const data=fixture(),proof=data.entries[1]
  for (const fields of [{status:'rejected'},{status:'pending'},{changeId:'other'},{purpose:'subscription'},
    {amount:'42'},{currency:'USD'}] as Entry['fields'][]) {
    assert.equal(impact({...data,entries:[data.entries[0],{...proof,fields:{...proof.fields,...fields}}]}),undefined)
  }
  for (const patch of [{authorId:'other'},{studentId:'s2'},{recipientId:'other'},{staffId:'other'}])
    assert.equal(impact({...data,entries:[data.entries[0],{...proof,...patch}]}),undefined)
  assert.equal(impact({...data,entries:[data.entries[0]]}),undefined)
  data.lessons.forEach(l=>l.date=term.end)
  assert.equal(impact(data),undefined)
  assert.equal(receipt(toggle(data)),undefined)
})

// Keep the real subscription, receipt and office components mounted. The
// native controls are replaced by a small in-memory host for both languages.
test('stop, cancel, undo and office follow-up stay visible in English and Arabic',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  const {createRoot}=require('react-dom/client') as {createRoot:(host:unknown)=>{
    render:(element:React.ReactNode)=>void;unmount:()=>void}}
  const restore:(()=>void)[]=[]
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globalThis,name,old);else Reflect.deleteProperty(globalThis,name)})
  }
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type ControlProps={text?:string;label?:string;disabled?:boolean;onPress?:()=>unknown}
  const controls=new Set<ControlProps>()
  function Control(p:ControlProps) {
    React.useLayoutEffect(()=>{controls.add(p);return ()=>{controls.delete(p)}},[p])
    return null
  }
  const group=({children}:React.PropsWithChildren)=>children
  const txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  let lang:Lang='en'
  const t=(ar:string,en:string)=>lang==='ar'?ar:en
  mock('react-native',{View:group,Platform:{OS:'web'}})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  mock('../ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Txt:txt,Tag:Control,
    Stack:group,Row:group,Card:group,Split:group,Empty:()=>null,Section:()=>null,Line:()=>null,c:{},
    useLayout:()=>({t,lang,width:320,fontScale:1})})
  mock('expo-clipboard',{})
  mock('expo-intent-launcher',{})
  mock('../community/files',{})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  tc.after(async()=>{
    try {await React.act(async()=>root.unmount())}
    finally {restore.reverse().forEach(f=>f())}
  })
  const {Subscriptions}=require('../requests/Subscriptions') as typeof import('../requests/Subscriptions')
  const {Subscriptions:Office}=require('../office/subscriptions') as typeof import('../office/subscriptions')
  const {FinanceContext}=require('../finance/common') as typeof import('../finance/common')
  const {Parents,Reviews}=require('../finance/payments') as typeof import('../finance/payments')
  const {receiptBookingIssue}=require('../finance/receipt') as typeof import('../finance/receipt')
  const {BookingFacts}=require('../requests/BookingFacts') as typeof import('../requests/BookingFacts')
  let data=fixture()
  const saved:Mutation[][]=[]
  const visits:unknown[]=[]
  async function show(view:'subscriptions'|'office'|'payments'|'review'|'quote',language:Lang='en',second=false) {
    lang=language
    const actor=second?otherGuardian(data):view==='office'||view==='review'?demoActor('manager',data):parent(data)
    const student=data.students.find(s=>s.id==='s1')!
    const p:ScreenProps={lang,t,actor,data:second?familyCopy(data):data,student,route:{name:'subscriptions'},busy:false,demo:!second,toast(){},back(){},
      selectStudent(){},go:(name,params)=>visits.push([name,params]),
      save:async rows=>{saved.push(rows);data=applyBatch(data,rows);return true}}
    const node=view==='subscriptions'?React.createElement(Subscriptions,{p:{...p,...familyScope(p)!}}):
      view==='office'?React.createElement(Office,{p,student}):
      view==='quote'?React.createElement(BookingFacts,{item:{...data.tickets[0],status:'pending'}}):
      React.createElement(FinanceContext.Provider,{value:p},React.createElement(view==='review'?Reviews:Parents))
    await React.act(async()=>root.render(node))
  }
  const text=()=>[...controls].map(c=>c.text).filter(Boolean).join(' ')
  const control=(label:string)=>[...controls].find(c=>c.label===label && !c.disabled)
  async function tap(label:string) {
    const press=control(label)?.onPress
    assert.ok(press,'Missing '+label+' in '+text())
    await React.act(async()=>{await press()})
  }
  await tc.test('both languages warn the second guardian before and after stopping without identifying a pending proposal',async()=>{
    data=pendingFixture()
    const privateDetails=/private-|[29] Jul 2026|16 Jul 2026|[29] يوليو 2026|16 يوليو 2026|09:00|40\.00 EGP/
    await show('subscriptions','en',true)
    await tap('Stop auto-renewal')
    assert.match(text(),/Stopping renewal will prevent.*paid lesson change.*manual settlement.*Do not pay again/)
    assert.doesNotMatch(text(),privateDetails)
    await tap('Cancel')
    await show('subscriptions','ar',true)
    await tap('إيقاف التجديد التلقائي')
    assert.match(text(),/إذا أوقفت التجديد.*تغيير موعد.*تسوية رسوم التغيير يدويًا.*لا تدفع مجددًا/)
    assert.doesNotMatch(text(),privateDetails)
    await tap('تأكيد إيقاف التجديد')
    await show('subscriptions','ar',true)
    assert.match(text(),/تعذّر تنفيذ تغيير موعد.*التراجع عن الإيقاف قبل.*تسوية رسوم التغيير يدويًا/)
    assert.doesNotMatch(text(),privateDetails)
    await tap('مراسلة الإدارة')
    assert.deepEqual(visits,[['request',{sub:'support'}]])
    await show('subscriptions','en',true)
    assert.match(text(),/cannot apply a paid lesson change.*undo the stop before.*manual settlement/)
    assert.doesNotMatch(text(),privateDetails)
    await tap('Undo stop and renew')
    await tap('Confirm renewal')
    await show('subscriptions','en',true)
    assert.doesNotMatch(text(),/manual settlement|paid lesson change/)
    assert.equal(saved.length,2)
    assert.ok(saved.every(batch=>batch.length===1 && batch[0].collection==='entries' && batch[0].record.kind==='tuition'))
    assert.equal(monthTotals(data.entries,'2026-06','EGP').changes,4000n)
    saved.length=visits.length=0
    data=fixture()
  })
  await show('quote')
  assert.match(text(),/change fee does not extend.*8 Jul 2026/)
  await show('subscriptions')
  await tap('Stop auto-renewal')
  assert.match(text(),/Stopping renewal will block access.*1 Jul 2026, 15 Jul 2026/)
  assert.match(text(),/manual settlement.*Do not pay again.*no automatic refund/)
  assert.doesNotMatch(text(),/[78] Jul 2026|private-/)
  await tap('Cancel')
  assert.equal(saved.length,0)
  await show('subscriptions','ar')
  await tap('إيقاف التجديد التلقائي')
  assert.match(text(),/إذا أوقفت التجديد.*1 يوليو 2026، 15 يوليو 2026/)
  await tap('تأكيد إيقاف التجديد')
  assert.equal(saved.length,1)
  assert.deepEqual(saved[0].map(row=>row.collection==='entries'?row.record.kind:row.collection),['tuition'])
  assert.equal(receiptBookingIssue(data,parent(data),data.entries[1]),'destination')
  await show('subscriptions','ar')
  assert.match(text(),/الاشتراك لا يغطي.*15 يوليو 2026.*التراجع عن الإيقاف قبل.*بتوقيت القاهرة/)
  await tap('مراسلة الإدارة')
  assert.deepEqual(visits,[['request',{sub:'support'}]])
  await show('office')
  assert.match(text(),/does not cover.*15 Jul 2026.*settle the change fee manually/)
  await show('review','ar')
  assert.match(text(),/الاشتراك لا يغطي.*15 يوليو 2026.*راجع التغطية مع الأسرة/)
  await tap('تفاصيل الإيصال')
  assert.match(text(),/راجع التغطية مع الأسرة/)
  await show('payments')
  assert.match(text(),/does not cover.*15 Jul 2026.*manual settlement/)
  await tap('Receipt details')
  assert.match(text(),/does not cover.*15 Jul 2026.*Do not pay again/)
  await show('subscriptions')
  await tap('Undo stop and renew')
  await tap('Confirm renewal')
  await show('payments')
  assert.doesNotMatch(text(),/manual settlement|does not cover/)
  assert.equal(receiptBookingIssue(data,parent(data),data.entries[1]),undefined)
  assert.equal(saved.length,2)
  data=toggle(data)
  tc.mock.timers.setTime(+midnight)
  data=applyBatch(data,maintenance(data,midnight))
  await show('subscriptions')
  assert.match(text(),/15 Jul 2026.*no longer be undone/)
  assert.equal(control('Undo stop and renew'),undefined)
  await show('review')
  assert.match(text(),/15 Jul 2026.*no longer be undone/)
  assert.doesNotMatch(text(),/can undo/)
  assert.equal(monthTotals(data.entries,'2026-06','EGP').changes,4000n)
})
