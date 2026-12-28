import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { applyBatch } from '../core/records'
import { plusDays, today } from '../core/time'
import type { Lesson, Registration, Route, ScreenProps, Student, Subscription } from '../core/types'
import { handover } from './handover'
import { processIntake } from './rules'

const item:Registration = {id:'application-X',name:'Applicant',age:9,guardian:'Guardian',phone:'000000000',
  email:'guardian@example.invalid',activity:'online',branch:'North',level:'',notes:'private note',preferredDays:[],
  preferredTime:'',createdAt:'2027-01-01T08:00:00.000Z',status:'contacted',assignedTeacher:'teacher'}
const student:Student = {id:'pupil',name:item.name,nameEn:'',teacherId:'teacher',code:'CODE-X',activity:'online',
  branch:item.branch,level:item.level,email:item.email,phone:item.phone,age:item.age}
const now = {date:'2027-01-02',time:'11:00'}
const lesson:Lesson = {id:'lesson',activity:'online',date:now.date,time:'11:30',duration:30,teacherId:'teacher',
  studentIds:[student.id],title:'private title',titleEn:'',status:'scheduled',meetingId:'private room'}
const term:Subscription = {id:'term',studentId:student.id,activity:'online',status:'active',sessions:4,start:now.date,end:now.date}

function fixture(role:'manager'|'coordinator'='coordinator'):ScreenProps {
  return {
    route:{name:'enrollments',id:item.id},lang:'en',t:(_,en)=>en,demo:false,busy:false,student:undefined,
    actor:{id:'staff',role,name:'Staff',studentIds:[]},
    data:{revision:0,registrations:[{...item}],students:[],lessons:[],subscriptions:[],entries:[],evaluations:[],
      notices:[],work:[],plan:[],progress:[],tickets:[],people:[
        {id:'staff',role,name:'Staff',nameEn:'',active:true},
        {id:'teacher',role:'teacher',name:'معلّم',nameEn:'Teacher A',active:true},
        {id:'other',role:'teacher',name:'معلّم آخر',nameEn:'Teacher B',active:true},
      ]},
    save:async()=>assert.fail('unexpected write'),go:()=>assert.fail('unexpected navigation'),back(){},toast(){},selectStudent(){},
  }
}

function accepted(role?:'manager'|'coordinator') {
  const p = fixture(role)
  const result = processIntake(p,item.id,'accepted','',student)
  assert.ok(Array.isArray(result))
  p.data = applyBatch(p.data,result)
  assert.equal(p.data.registrations[0].acceptedStudentId,student.id)
  p.actor.studentIds = [student.id]
  return p
}

function linked(p:ScreenProps) {
  const result = handover(p,now)
  assert.ok(result?.state === 'linked')
  return result
}

test('the saved ID survives a new route and reload and selects the exact student among lookalikes',() => {
  for (const role of ['coordinator','manager'] as const) {
    const saved = accepted(role)
    const p = {...fixture(role),actor:structuredClone(saved.actor),data:structuredClone(saved.data)}
    const twin = {...student,code:'OTHER',id:'lookalike'}
    p.data.students.unshift(twin)
    p.actor.studentIds.unshift(twin.id)
    assert.equal(linked(p).student.id,student.id)
    assert.equal(linked({...p,route:{...p.route,sub:twin.id}}).student.id,student.id)
    p.data.students[1].name = 'Updated name'
    assert.equal(linked(p).student.name,'Updated name')
    assert.deepEqual(handover({...p,actor:{...p.actor,studentIds:[twin.id]}}),{state:'unavailable'})
    for (const patch of [{branch:'north'},{branch:'North '},{activity:'onsite' as const}]) {
      p.data.students = [twin,{...student,...patch}]
      assert.deepEqual(handover(p),{state:'unavailable'})
    }
    p.data.students = [twin]
    assert.deepEqual(handover(p),{state:'unavailable'})
    p.data.registrations = []
    assert.equal(handover(p),undefined)
  }
})

test('old or redacted records cannot use route parameters, matching fields or extra answers as a link',() => {
  const p = accepted()
  p.data.registrations = [{...item,status:'accepted',extra:{acceptedStudentId:student.id}}]
  p.route.sub = student.id
  assert.deepEqual(handover(p),{state:'unlinked'})
  p.route.id = student.id
  assert.equal(handover(p),undefined)
})

test('only active, correctly identified office staff in scope can reopen an acceptance',() => {
  const p = accepted()
  for (const role of ['teacher','parent','visitor'] as const)
    assert.equal(handover({...p,actor:{...p.actor,role}}),undefined)
  assert.equal(handover({...p,actor:{...p.actor,id:'second'}}),undefined)
  p.data.people.push({...p.data.people[0],id:'second',role:'manager'})
  assert.equal(handover({...p,actor:{...p.actor,id:'second'}}),undefined)
  assert.equal(linked({...p,actor:{...p.actor,id:'second',role:'manager'}}).student.id,student.id)
  assert.equal(linked({...p,actor:{...p.actor,branchScope:item.branch}}).student.id,student.id)
  assert.equal(handover({...p,actor:{...p.actor,branchScope:'north'}}),undefined)
  assert.equal(handover({...p,route:{name:'student',id:item.id}}),undefined)
  for (const status of ['pending','contacted','declined'] as const)
    assert.equal(handover({...p,data:{...p.data,registrations:[{...item,status,acceptedStudentId:student.id}]}}),undefined)
  p.data.people[0].active = false
  assert.equal(handover(p),undefined)
})

test('intake writes a link only for a complete new profile in the application branch',() => {
  const p = fixture()
  for (const status of ['contacted','declined'] as const) {
    const result = processIntake(p,item.id,status,'Followed up',student)
    assert.ok(Array.isArray(result))
    assert.equal(result.length,1)
    assert.ok(!('acceptedStudentId' in result[0].record))
  }
  for (const patch of [{id:''},{branch:'north'},{phone:'123456789'},{age:10},{level:'another'},
    {activity:'onsite' as const},{name:item.name+' '},{email:item.email.toUpperCase()}])
    assert.equal(typeof processIntake(p,item.id,'accepted','',{...student,...patch}),'string')
  const legacy = processIntake(p,item.id,'accepted','',{...student,age:undefined})
  assert.ok(Array.isArray(legacy))
  assert.ok(!('acceptedStudentId' in legacy[0].record))
  for (const actor of [{...p.actor,id:'unknown'},{...p.actor,role:'manager' as const},
    {...p.actor,id:'teacher',role:'teacher' as const}])
    assert.equal(typeof processIntake({...p,actor},item.id,'accepted','',student),'string')
  p.actor.branchScope = 'South'
  assert.equal(typeof processIntake(p,item.id,'accepted','',student),'string')
  p.actor.branchScope = item.branch
  p.data.people[0].active = false
  assert.equal(typeof processIntake(p,item.id,'accepted','',student),'string')
  const saved = accepted()
  assert.equal(typeof processIntake(saved,item.id,'accepted','',{...student,id:'another',code:'NEW'}),'string')
})

test('checks only visible group participants and the first remaining scheduled lesson in the same program',() => {
  const p = accepted()
  p.data.lessons = [
    {...lesson,id:'later',time:'15:00'}, {...lesson,id:'ended',time:'10:30'},
    {...lesson,id:'cancelled',status:'cancelled',time:'11:01'}, {...lesson,id:'done',status:'complete',time:'11:02'},
    {...lesson,id:'other',studentIds:['missing'],time:'11:03'}, {...lesson,id:'other program',activity:'camp',time:'11:04'},
    {...lesson,id:'hidden group',studentIds:[student.id,'missing'],time:'11:05'}, lesson,
  ]
  const original = structuredClone(p.data)
  assert.equal(linked(p).lesson?.id,lesson.id)
  assert.deepEqual(p.data,original)
  p.data.lessons = [{...lesson,studentIds:['second',student.id]}]
  p.data.students.push({...student,id:'second',code:'OTHER'})
  assert.equal(linked(p).lesson,undefined)
  p.actor.studentIds.push('second')
  assert.equal(linked(p).lesson?.id,lesson.id)
  p.data.subscriptions = [term]
  assert.equal(linked(p).canInvite,true)
  p.data.lessons = [{...lesson,time:'10:45'}]
  assert.equal(linked(p).canInvite,false)
})

test('uses the latest assignment and checks the actual lesson date, including both term boundaries',() => {
  const p = accepted()
  assert.equal(linked(p).next,'subscription')
  p.data.subscriptions = [term]
  assert.equal(linked(p).next,'lesson')
  assert.equal(linked(p).canInvite,false)
  p.data.lessons = [lesson]
  assert.equal(linked(p).canInvite,true)
  for (const patch of [{studentId:'other'},{status:'paused' as const},{status:'expired' as const},{activity:'camp' as const}]) {
    p.data.subscriptions = [{...term,...patch}]
    assert.equal(linked(p).next,'subscription')
    assert.equal(linked(p).canInvite,false)
  }
  const tomorrow = plusDays(now.date,1)
  const future = {...term,id:'future',start:tomorrow,end:tomorrow}
  p.data.subscriptions = [future]
  assert.equal(linked(p).covered,false)
  p.data.lessons = [{...lesson,date:tomorrow}]
  p.data.subscriptions = [term]
  assert.equal(linked(p).covered,false)
  p.data.subscriptions.push(future)
  assert.equal(linked(p).canInvite,true)
  p.data.students = [{...student,teacherId:'other'}]
  assert.equal(linked(p).teacher?.id,'other')
  assert.equal(linked(p).canInvite,false)
  p.data.people[2].active = false
  assert.equal(linked(p).next,'profile')
  assert.equal(linked(p).canInvite,false)
})

test('acceptance, Back, action destinations and explicit generic copy in both languages at three widths',async context => {
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(n:React.ReactNode)=>string}
  function substitute(name:string,exports:unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    context.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  let width = 320
  const copies:string[] = [], routes:Route[] = []
  const actions = new Map<string,()=>void>()
  substitute('react-native',Object.create(require('react-native-web'),{
    useWindowDimensions:{value:()=>({width,height:768,scale:1,fontScale:1})},
  }))
  substitute('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  substitute('react-native-svg',{__esModule:true,default:()=>null,G:()=>null,Path:()=>null})
  substitute('expo-clipboard',{setStringAsync:async (value:string)=>{copies.push(value); return true}})
  const ui = require('../ui') as typeof import('../ui')
  substitute('../ui',{...ui,Button:(props:React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled) actions.set(props.label,props.onPress)
    return React.createElement(ui.Button,props)
  }})
  const {OfficeScreen} = require('./index') as typeof import('./index')
  const {findApplications} = require('./intake') as typeof import('./intake')
  let scrolled = 0
  const p = {...fixture(),scrollTop:()=>scrolled++}
  const render = (route = p.route) => {
    actions.clear()
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:p.lang},
      React.createElement(OfficeScreen,{...p,route})))
  }
  p.go = (name,params) => routes.push({name,...params})
  p.save = async () => false
  assert.doesNotMatch(render(),/First lesson checklist/)
  await actions.get('Accept and create profile')!()
  assert.equal(scrolled,0)
  assert.equal(handover(p),undefined)
  assert.equal(p.data.registrations[0].acceptedStudentId,undefined)
  p.save = async changes => {
    assert.deepEqual(changes.map(row=>row.collection),['registrations','students'])
    p.data = applyBatch(p.data,changes)
    p.actor.studentIds = p.data.students.map(s=>s.id)
    return true
  }
  render()
  await actions.get('Accept and create profile')!()
  assert.equal(scrolled,1)
  assert.deepEqual(routes,[])
  const id = p.data.students[0].id
  assert.equal(p.data.registrations[0].acceptedStudentId,id)
  assert.deepEqual(findApplications(p,'closed',item.id).items,p.data.registrations)
  assert.equal(findApplications(p,'open',item.id).exact?.id,item.id)
  assert.deepEqual(findApplications(p,'closed',id).items,[])
  assert.match(render({...p.route}),/No current or upcoming term visible/)
  actions.get('Open profile')!()
  actions.get('Review subscription')!()
  actions.get('Schedule lesson')!()
  assert.deepEqual(routes,[{name:'student',id},{name:'student',id,sub:'subscription'},{name:'createSession',id}])
  assert.ok(!actions.has('Copy draft'))
  const date = plusDays(today(),1)
  p.data.subscriptions = [{...term,studentId:id,start:date,end:date}]
  assert.match(render(),/Upcoming/)
  actions.get('Schedule lesson')!()
  assert.deepEqual(routes.at(-1),{name:'createSession',id,sub:date})
  p.data.lessons = [{...lesson,studentIds:[id],date}]
  assert.match(render(),/Active on lesson date/)
  assert.equal(copies.length,0)
  actions.get('Open lesson')!()
  assert.deepEqual(routes.at(-1),{name:'lesson',id:lesson.id})
  for (width of [320,390,1366]) for (const lang of ['ar','en'] as const) {
    p.lang = lang
    const ar = lang === 'ar'
    p.t = (a,b) => ar ? a : b
    const html = render({...p.route})
    assert.ok(!html.includes(id))
    assert.match(html,ar ? /الاستعداد للحصة الأولى/ : /First lesson checklist/)
    assert.match(html,ar ? /افتح الطلب من الأرشيف/ : /reopen this application from the archive/)
    assert.match(html,ar ? /بتوقيت القاهرة/ : /Cairo time/)
    assert.match(html,ar ? /صلاحية دخول الأسرة غير معروفة/ : /Family access is unknown/)
    assert.doesNotMatch(html,/private room|private title/)
    const copy = ar ? 'نسخ المسودة' : 'Copy draft'
    await actions.get(copy)!()
    const draft = copies.at(-1)!
    assert.ok(html.includes(draft))
    assert.match(draft,ar ? /^أهلًا بكم/ : /^Welcome to Awtad/)
    for (const field of [item.name,item.email,item.guardian,item.phone,item.id,item.notes,p.data.students[0].code,id,date,lesson.time,'@','http'])
      assert.ok(!draft.includes(field))
    const [saved] = p.data.registrations
    const {acceptedStudentId,...legacy} = saved
    p.data.registrations = [legacy]
    assert.match(render({...p.route,sub:id}),ar ? /لا يوجد ربط مؤكّد/ : /No verified profile link/)
    assert.deepEqual([...actions.keys()],[ar ? 'فتح قائمة الطلاب' : 'Open student list',ar ? 'العودة إلى التسجيلات' : 'Back to registrations'])
    p.data.registrations = [saved]
  }
  assert.equal(copies.length,6)
})
