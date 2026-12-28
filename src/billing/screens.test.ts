import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {applyBatch} from '../core/records'
import {createSeed, demoActor} from '../core/seed'
import type {Lang, Mutation, ScreenProps} from '../core/types'
import {familyScope} from '../requests/scope'
import {dues, maintenance, plans, tuitionEntry} from './model'

// Keep the actual screen state, click handlers and validation mounted while
// replacing the native controls with an in-memory test host.
test('office review, failed saves, stop confirmation, undo and legacy opt-in work across both languages',async t=>{
  const stamp=new Date('2026-06-19T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now:stamp})
  const {createRoot}=require('react-dom/client') as {createRoot:(node:unknown)=>{
    render:(node:React.ReactNode)=>void;unmount:()=>void
  }}
  const restore:Array<()=>void>=[]
  for (const [key,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const saved=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    restore.push(()=>{if(saved) Object.defineProperty(globalThis,key,saved);else Reflect.deleteProperty(globalThis,key)})
  }
  function stub(name:string,exports:unknown) {
    const id=require.resolve(name), old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  t.after(async()=>{
    try {await React.act(async()=>root.unmount())} finally {for (const fn of restore) fn()}
  })
  type Props={label?:string;text?:string;disabled?:boolean;onPress?:()=>unknown;onChangeText?:(v:string)=>void}
  const controls=new Set<Props>()
  function Control(props:Props) {
    React.useLayoutEffect(()=>{controls.add(props);return ()=>{controls.delete(props)}},[props])
    return null
  }
  const Group=({children}:React.PropsWithChildren)=>children
  const Txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  stub('react-native',{View:Group})
  stub('lucide-react-native',{Wallet:()=>null,MessagesSquare:()=>null})
  stub('../ui',{Button:Control,Field:Control,Choice:Control,Tag:Control,NoticeBox:Control,Txt,Stack:Group,Row:Group,
    accents:require('../ui/palette').accents,Card:Group,Empty:()=>null,Line:()=>null,Section:()=>null,c:{},useLayout:()=>({width:320,fontScale:1})})
  const {Subscriptions:Office}=require('../office/subscriptions') as typeof import('../office/subscriptions')
  const {StudentScreen}=require('../office/students') as typeof import('../office/students')
  const {Requests}=require('../office/requests') as typeof import('../office/requests')
  const {Subscriptions:Family}=require('../requests/Subscriptions') as typeof import('../requests/Subscriptions')
  const {BillingSummary}=require('./Summary') as typeof import('./Summary')
  const studentId='s1'
  let data=createSeed(stamp)
  data.subscriptions=[]
  data.entries=[]
  const saved:Mutation[][]=[]
  let success=false
  async function show(role:'manager'|'parent'|'teacher',view:'office'|'family'|'summary'|'student'|'request',lang:Lang='en') {
    const student=data.students.find(s=>s.id===studentId)!
    const p:ScreenProps={data,student,actor:demoActor(role,data),lang,t:(ar,en)=>lang==='ar'?ar:en,
      route:{name:'subscriptions'},demo:true,busy:false,toast(){},back(){},go(){},selectStudent(){},
      save:async changes=>{
        if (!success) return false
        saved.push(changes)
        data=applyBatch(data,changes)
        return true
      }}
    const node=view==='request'?React.createElement(Requests,{...p,route:{name:'requests',id:'renew'}}):
      view==='student'?React.createElement(StudentScreen,{...p,route:{name:'student',id:studentId}}):
      view==='office'?React.createElement(Office,{p,student}):view==='family'?
      React.createElement(Family,{p:{...p,...familyScope(p)!}}):React.createElement(BillingSummary,{p,studentId,compact:true})
    await React.act(async()=>root.render(node))
  }
  const text=()=>Array.from(controls,c=>c.text).filter(Boolean).join(' ')
  const find=(label:string)=>Array.from(controls).find(c=>c.label===label && !c.disabled)
  async function tap(label:string) {
    const press=find(label)?.onPress
    assert.ok(press,'Missing button '+label+' '+text())
    await React.act(async()=>{await press()})
  }
  async function type(label:string,value:string) {
    const edit=find(label)?.onChangeText
    assert.ok(edit,'Missing field '+label)
    await React.act(async()=>edit(value))
  }
  await show('parent','summary')
  assert.match(text(),/No fee is on file/)
  await show('manager','office')
  await tap('New online subscription')
  await tap('Half-month')
  await type('Lessons per term','٤')
  await type('First term fee','١٥٠٫٠٥')
  await tap('Review fees and dates')
  assert.match(text(),/165\.06 EGP/)
  assert.equal(saved.length,0)
  await tap('Save and enable renewal')
  assert.match(text(),/Changes were not saved/)
  assert.equal(saved.length,0)
  success=true
  await tap('Save and enable renewal')
  assert.deepEqual(saved[0].map(m=>m.collection),['subscriptions','entries'])
  assert.equal(data.subscriptions[0].start,'2026-06-15')
  assert.equal(data.subscriptions[0].end,'2026-06-30')
  assert.equal(dues(data,studentId,'2026-06-19')[0].amount,BigInt(15005))
  await show('parent','summary')
  assert.match(text(),/Balance due · 150\.05 EGP/)
  assert.match(text(),/Next term only ·\s*165\.06 EGP/)
  await show('parent','family')
  await tap('Stop auto-renewal')
  assert.equal(saved.length,1)
  assert.match(text(),/1 Jul 2026/)
  await tap('Cancel')
  assert.equal(saved.length,1)
  await tap('Stop auto-renewal')
  await tap('Confirm stop')
  await show('parent','summary')
  assert.match(text(),/Renewal stopped/)
  assert.doesNotMatch(text(),/Next term only|165\.06 EGP/)
  await show('parent','family','ar')
  assert.match(text(),/التجديد متوقف باختيار الأسرة/)
  assert.equal(plans(data,studentId)[0].renew,false)
  await tap('التراجع عن إيقاف التجديد')
  await tap('تأكيد إعادة التجديد')
  assert.equal(plans(data,studentId)[0].renew,true)
  await show('teacher','summary')
  assert.equal(text(),'')
  await show('parent','summary','ar')
  assert.match(text(),/حالة سداد الاشتراك/)
  assert.match(text(),/سعر المدة القادمة فقط/)
  data={...data,entries:[],subscriptions:[{...data.subscriptions[0],id:'legacy',start:'2026-06-06',end:'2026-06-24'}]}
  await show('manager','office')
  await tap('Enable auto-renewal')
  await type('Current rate per term','200')
  await tap('Review fees and dates')
  await tap('Save and enable renewal')
  assert.deepEqual(saved.at(-1)?.map(m=>m.collection),['entries'])
  assert.deepEqual(dues(data,studentId,'2026-06-30'),[])
  const july=applyBatch(data,maintenance(data,new Date('2026-06-30T21:00:00Z')))
  assert.equal(dues(july,studentId,'2026-07-01')[0].amount,BigInt(22000))
  const previous=saved.length
  await show('manager','office')
  await tap('Change status')
  await tap('Ended')
  await tap('Save subscription')
  assert.equal(saved.length,previous)
  await tap('Confirm end of term')
  assert.equal(data.subscriptions[0].status,'expired')

  data={...data,subscriptions:[{...data.subscriptions[0],status:'active'}],tickets:[
    {id:'renew',kind:'renew',studentId,submittedBy:'p1',status:'pending',createdAt:stamp.toISOString(),message:'Renew'}]}
  await show('manager','request')
  assert.match(text(),/family renewal decision/)
  assert.equal(find('Renew subscription'),undefined)
  assert.ok(find('Leave pending'))
  await show('manager','request','ar')
  assert.match(text(),/قرار التجديد/)
  assert.equal(find('تجديد الاشتراك'),undefined)
  await tap('رفض')
  assert.ok(find('حفظ الرفض والسبب'))

  await show('manager','student')
  await tap('Edit profile')
  await tap('On-site Quran')
  assert.match(text(),/Pause the online term/)
  assert.equal(find('Save student'),undefined)
  await tap('Pause the online term when saving')
  assert.ok(find('Save student'))
  await tap('Football')
  assert.equal(find('Save student'),undefined)
  await tap('Pause the online term when saving')
  data={...data,revision:data.revision+1}
  await show('manager','student','ar')
  assert.match(text(),/أوقف اشتراك الأونلاين/)
  assert.equal(find('حفظ الطالب'),undefined)
  await tap('إيقاف اشتراك الأونلاين مؤقتًا عند الحفظ')
  await tap('حفظ الطالب')
  assert.deepEqual(saved.at(-1)?.map(m=>m.collection),['students','subscriptions'])
  assert.equal(data.students[0].activity,'football')
  assert.equal(data.subscriptions[0].status,'paused')

  // Both views must distinguish an unknown time from a zero refund, even
  // when the office closure is viewed after the original term end.
  const autumn=new Date('2026-10-30T10:00Z')
  t.mock.timers.setTime(autumn.getTime())
  data=createSeed(autumn)
  const october={id:'oct',activity:'online' as const,status:'active' as const,studentId,sessions:4,
    start:'2026-10-01',end:'2026-10-31'}
  data.subscriptions=[october]
  data.lessons=[{...data.lessons[0],date:'2026-10-29',time:'23:30',activity:'online',studentIds:[studentId],status:'complete'}]
  data.entries=[tuitionEntry(october,{mode:'current',cadence:'month',amount:'10000',currency:'EGP'},'m1',autumn.toISOString()),
    {id:'partial',kind:'receipt',studentId,authorId:'p1',createdAt:autumn.toISOString(),
      fields:{month:'2026-10',amount:'3000',currency:'EGP',purpose:'subscription',status:'approved'}}]
  for (const closed of [false,true]) {
    if (closed) {
      data.subscriptions=[{...october,status:'expired'}]
      data=applyBatch(data,maintenance(data,autumn))
      t.mock.timers.setTime(Date.parse('2026-11-01T10:00Z'))
    }
    for (const [role,screen] of [['parent','family'],['manager','office']] as const) {
      await show(role,screen)
      assert.match(text(),/70\.00 EGP/)
      assert.match(text(),/Cairo.*manually/)
      assert.doesNotMatch(text(),/27\.00 EGP|non-refundable|Cancelled before lessons started/)
      await show(role,screen,'ar')
      assert.match(text(),/القاهرة.*مراجعة الإدارة/)
    }
  }
})
