import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import { plusDays, today } from '../core/time'
import type { Actor, Lang, Mutation, Role, Route, ScreenProps } from '../core/types'

// Mount the real office components and shared controls with inert native
// primitives. Use the same route object on Back, just like useJourney.
test('office navigation and edits on a narrow phone',async suite=>{
  const {createRoot} = require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(node:React.ReactNode)=>void;unmount:()=>void}
  }
  const undo:Array<()=>void> = []
  const globals = globalThis as Record<string,unknown>
  for (const [key,value] of Object.entries({IS_REACT_ACT_ENVIRONMENT:true,window:{HTMLIFrameElement:class {}}})) {
    const old = Object.getOwnPropertyDescriptor(globals,key)
    Object.defineProperty(globals,key,{value,configurable:true})
    undo.push(()=>{if(old)Object.defineProperty(globals,key,old);else delete globals[key]})
  }
  function replace(name:string,exports:unknown) {
    const id = require.resolve(name),old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    undo.push(()=>{if(old)require.cache[id]=old;else delete require.cache[id]})
  }
  type Control = {accessibilityLabel?:string;accessibilityHint?:string;disabled?:boolean;value?:string;
    onChangeText?:(v:string)=>void;onSubmitEditing?:()=>unknown;onPress?:()=>unknown;text?:string;children?:React.ReactNode}
  const controls = new Set<Control>()
  function Primitive(props:Control) {
    React.useLayoutEffect(()=>{controls.add(props);return ()=>{controls.delete(props)}},[props])
    return props.children ?? null
  }
  const Text = ({children}:Control)=>React.createElement(Primitive,{text:React.Children.toArray(children).join('')})
  replace('react-native',{Text,TextInput:Primitive,Pressable:Primitive,View:Primitive,
    Platform:{OS:'web'},useWindowDimensions:()=>({width:320,height:690,fontScale:1})})
  replace('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  replace('react-native-svg',{__esModule:true,default:()=>null,G:()=>null,Path:()=>null})
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{try {await React.act(async()=>root.unmount())} finally {undo.reverse().forEach(fn=>fn())}})
  const {Language} = require('../ui') as typeof import('../ui')
  const {OfficeScreen} = require('./index') as typeof import('./index')
  const {IntakeDraftScope} = require('./intakeDrafts') as typeof import('./intakeDrafts')
  let data = createSeed()
  const visits:Route[] = [], saves:Mutation[][] = []
  let accept = true, backs = 0
  async function show(route:Route,role:Role='coordinator',lang:Lang='en',viewVersion=1,scope?:Pick<Actor,'branchScope'|'studentIds'>) {
    const p:ScreenProps = {actor:{...demoActor(role,data),...scope},lang,t:(ar,en)=>lang==='ar'?ar:en,route,data,student:undefined,
      demo:true,busy:false,selectStudent(){},back(){backs++},toast(){},go(name,params){visits.push({name,...params})},
      async save(changes) {if(!accept)return false;saves.push(changes);data=applyBatch(data,changes);return true}}
    const page={...p,key:JSON.stringify([role,route,viewVersion]),session:{viewVersion}}
    const scoped=React.createElement(IntakeDraftScope,{owner:JSON.stringify([role,p.actor.id,p.actor.branchScope,viewVersion]),children:React.createElement(OfficeScreen,page)})
    await React.act(async()=>root.render(React.createElement(Language.Provider,{value:lang},scoped)))
  }
  const words = ()=>[...controls].flatMap(c=>c.text?[c.text]:[]).join(' ')
  const field = (label:string)=>[...controls].find(c=>c.onChangeText && c.accessibilityLabel===label)
  const action = (label:string,hint?:string)=>[...controls].find(c=>c.accessibilityLabel===label && !c.disabled &&
    c.onPress && (!hint || c.accessibilityHint===hint))?.onPress
  async function press(label:string,hint?:string) {
    const run = action(label,hint)
    assert.ok(run,label+' unavailable · '+words())
    await React.act(async()=>{await run()})
  }
  async function type(label:string,value:string) {
    const change = field(label)?.onChangeText
    assert.ok(change,label+' unavailable · '+words())
    await React.act(async()=>change(value))
  }
  async function enter(label:string) {
    const submit = field(label)?.onSubmitEditing
    assert.ok(submit,label)
    await React.act(async()=>{await submit()})
  }

  await suite.test('shared contacts require selection, exact codes lead, and Back alone restores search', async()=>{
    data=createSeed()
    const list:Route = {name:'roster'}
    const search = 'Search by name, code, phone or teacher'
    await show(list)
    await type(search,'family@example.invalid')
    await enter(search)
    assert.equal(visits.length,0)
    assert.match(words(),/Check the student code/)
    await type(search,'٨١٠٢٠١')
    await enter(search)
    const profile = visits.pop()!
    assert.equal(profile.id,'s1')
    await show(profile)
    await show(list)
    assert.equal(field(search)?.value,'٨١٠٢٠١')
    await show(profile)
    await show({...list})
    assert.equal(field(search)?.value,'')
    await show(profile)
    await show(list,'coordinator','en',2)
    assert.equal(field(search)?.value,'')
  })

  await suite.test('a decline cannot inherit the prior contact response', async()=>{
    data=createSeed()
    const original = data.registrations[0]
    Object.assign(original,{status:'contacted',response:'Called on Monday'})
    await show({name:'enrollments',id:original.id})
    await press('Decline')
    assert.equal(field('Reason for declining')?.value,'')
    await press('Confirm decline')
    assert.equal(saves.length,0)
    await type('Reason for declining','No suitable time')
    await press('Record contact')
    assert.equal(field('Contact outcome and notes')?.value,'Called on Monday')
    await press('Decline')
    await press('Confirm decline')
    assert.equal(data.registrations[0].response,'No suitable time')
    assert.equal(data.registrations[0].status,'declined')
  })

  await suite.test('Arabic scheduling searches use the phone on file and keep the filter on return',async()=>{
    data=createSeed()
    const list:Route={name:'requests'}
    const ticket=data.tickets[0]
    data.students.find(s=>s.id===ticket.studentId)!.phone='+20 (10) 234-56789'
    const label='ابحث بالطالب أو نوع الطلب'
    await show(list,'coordinator','ar')
    await press('المواعيد')
    await type(label,'٢٠١٠٢٣٤٥٦٧٨٩')
    await enter(label)
    const detail=visits.pop()!
    assert.deepEqual(detail,{name:'requests',id:ticket.id})
    await show(detail,'coordinator','ar')
    await show(list,'coordinator','ar')
    assert.equal(field(label)?.value,'٢٠١٠٢٣٤٥٦٧٨٩')
    await press('مسح البحث')
    assert.equal(field(label)?.value,'')
  })

  await suite.test('the duplicate acknowledgement expires when another matching profile appears',async()=>{
    data=createSeed()
    const item=data.registrations[0]
    item.status='contacted'
    item.phone='٢٠١٠٢٣٤٥٦٧٨٩'
    const twin={...data.students[0],name:item.name,phone:'+20 (10) 234-56789'}
    data.students[0]=twin
    const route:Route={name:'enrollments',id:item.id}
    await show(route)
    await press('Mariam Hamdi')
    assert.equal(action('Accept and create profile'),undefined)
    await press('I verified this is a different student')
    assert.ok(action('Accept and create profile'))
    data.students.push({...twin,id:'another',code:'NEW-CODE'})
    await show(route)
    assert.equal(action('Accept and create profile'),undefined)
  })

  await suite.test('queue task buttons open the selected work and respect ownership',async()=>{
    data=createSeed()
    data.registrations=[]
    data.tickets=[]
    const date=plusDays(today(),-1)
    data.work=[{...data.work[0],date,title:'First task'},{...data.work[0],date,id:'target',title:'Second task'}]
    await show({name:'today'})
    await press('Open task','Second task')
    const route=visits.pop()!
    assert.deepEqual(route,{name:'work',id:'target',sub:date})
    await show(route)
    assert.match(words(),/Selected task Second task/)
    await show({name:'staffReport',id:'a1',sub:'task:target'},'manager')
    assert.match(words(),/Selected task Second task/)
    assert.equal(action('Mark done  ·  Second task'),undefined)
    await show({name:'staffReport',id:'m1',sub:'task:target'},'manager')
    assert.match(words(),/Record unavailable/)
    await show(route)
    await press('Mark done  ·  Second task')
    await show(route)
    assert.equal(data.work.find(w=>w.id==='target')?.completed,true)
    assert.match(words(),/Start here First task/)
  })

  await suite.test('repeat Enter keeps a student selected, a failed save keeps work, and Back shows saved lessons',async()=>{
    data=createSeed()
    const date=plusDays(today(),40)
    const route:Route={name:'createSession',id:'s1',sub:date}
    await show(route)
    const search='Find a student by name or code'
    await type(search,'810201')
    await enter(search)
    await type('Lesson title','Office booking')
    await type('Weekly occurrences (1 for a single lesson)','٢')
    await press('I checked students and dates')
    accept=false
    await press('Save lessons (2)')
    assert.equal(field('Lesson title')?.value,'Office booking')
    assert.match(words(),/Changes were not saved/)
    accept=true
    await press('Save lessons (2)')
    await show(route)
    const saved=data.lessons.filter(l=>l.title==='Office booking')
    assert.deepEqual(saved.map(l=>l.date).sort(),[date,plusDays(date,7)])
    assert.ok(saved.every(l=>l.studentIds.length===1 && l.studentIds[0]==='s1'))
    assert.match(words(),/Schedule saved/)
    await show({name:'lesson',id:saved[0].id})
    await show(route)
    assert.equal(field('Lesson title'),undefined)
    assert.match(words(),/Office booking/)
  })

  await suite.test('a queue review returns to the expanded queue and a fresh visit starts at five',async()=>{
    data=createSeed()
    data.work=[]
    data.tickets=[]
    data.registrations=Array.from({length:8},(_,i)=>({...data.registrations[0],id:'reg-'+i,name:'Applicant '+i}))
    const home:Route={name:'today'}
    await show(home)
    await press('Show more (3)')
    await press('Review application','Applicant 7')
    const route=visits.pop()!
    await show(route)
    await press('Decline')
    await type('Reason for declining','No suitable group')
    await press('Confirm decline')
    await show(route)
    const before=backs
    await press('Back to today’s work')
    assert.equal(backs,before+1)
    await show(home)
    assert.match(words(),/Applicant 6/)
    await show(route)
    await show({...home})
    assert.doesNotMatch(words(),/Applicant 6/)
    assert.ok(action('Show more (2)'))
  })

  await suite.test('the admissions list keeps expanded matches on Back and searches both languages within scope',async()=>{
    data=createSeed()
    const branch='التجمع الأول'
    const scope={branchScope:branch,studentIds:['s3']}
    data.registrations=Array.from({length:15},(_,i)=>({...data.registrations[0],activity:'football',
      id:'enrol-'+i,name:'Player '+i,branch:i===14?'First Settlement':branch}))
    const route:Route={name:'enrollments'}
    const search='Search by reference, name, phone or program'
    await show(route,'coordinator','en',1,scope)
    await type(search,'كرة القدم First Settlement')
    assert.match(words(),/14 results/)
    await press('Show more (2)')
    assert.match(words(),/Player 13/)
    assert.doesNotMatch(words(),/Player 14/)
    await show({name:'enrollments',id:'enrol-13',sub:'list'},'coordinator','en',1,scope)
    await show(route,'coordinator','ar',1,scope)
    assert.match(words(),/Player 13/)
    await type('ابحث بمرجع الطلب أو الاسم أو الهاتف أو البرنامج','Football')
    assert.match(words(),/النتائج · 14/)
    assert.ok(action('عرض المزيد (2)'))
    await show({name:'enrollments',id:'enrol-14'},'coordinator','en',1,scope)
    assert.match(words(),/Record unavailable/)
  })

  await suite.test('a mixed snapshot never offers an unavailable student or a dead queue link to a branch coordinator',async()=>{
    data=createSeed()
    const branch=data.students[0].branch
    const scope={branchScope:branch,studentIds:['s1','s3']}
    const open=(route:Route)=>show(route,'coordinator','en',1,scope)
    const item=data.registrations[0]
    item.status='contacted'
    data.students[2]={...data.students[2],name:item.name,phone:item.phone}
    data.tickets.push({...data.tickets[0],id:'missing',studentId:'missing'})
    await open({name:'today'})
    assert.equal(action('Review request'),undefined)
    await open({name:'requests'})
    assert.match(words(),/No requests here/)
    await open({name:'requests',id:'req1'})
    assert.match(words(),/Record unavailable/)
    await open({name:'roster'})
    assert.match(words(),/Students · 1\b/)
    await open({name:'student',id:'s3'})
    assert.match(words(),/Record unavailable/)
    await open({name:'createSession',id:'s3'})
    assert.match(words(),/Record unavailable/)
    await open({name:'createSession',id:'s1'})
    assert.doesNotMatch(words(),/810203|810206/)
    const group={...data.lessons[0],id:'mixed',studentIds:['s1','s3'],titleEn:'Mixed group'}
    data.lessons.push(group)
    data.tickets.push({...data.tickets[0],id:'mixed-ticket',studentId:'s1',lessonId:group.id})
    data.evaluations=[{...data.evaluations[0],studentId:'s1',lessonId:group.id}]
    await open({name:'student',id:'s1'})
    await press('Attendance')
    assert.match(words(),/No attendance recorded/)
    await press('Requests')
    assert.match(words(),/No requests/)
    await open({name:'requests',id:'mixed-ticket'})
    assert.match(words(),/Record unavailable/)
    await open({name:'today'})
    assert.equal(action('Review request'),undefined)
    await open({name:'schedule',sub:group.date})
    assert.doesNotMatch(words(),/Mixed group/)
    await open({name:'lesson',id:group.id})
    assert.match(words(),/Record unavailable/)
    await open({name:'enrollments',id:item.id})
    assert.doesNotMatch(words(),/profile matches|810203/)
  })

  await suite.test('teacher choices stay bounded and distinguish the same display name before admission',async()=>{
    data=createSeed()
    const item=data.registrations[0]
    item.status='contacted'
    const route:Route={name:'enrollments',id:item.id}
    data.people.push(...Array.from({length:120},(_,i)=>({...data.people[0],id:'extra-'+i,name:'معلّم '+i,nameEn:'Tutor '+i})),
      {...data.people[0],id:'twin',name:'مريم سعيد',nameEn:'Mariam Hamdi'})
    const search='Find a teacher'
    const submit='Accept and create profile'
    await show(route)
    assert.equal(action('Tutor 100'),undefined)
    await press('Show more (115)')
    assert.ok(action('Tutor 11'))
    await type(search,'Mariam')
    await enter(search)
    assert.equal(action(submit),undefined)
    assert.ok(action('Mariam Hamdi  ·  مريم حمدي'))
    assert.ok(action('Mariam Hamdi  ·  مريم سعيد'))
    await type(search,'مَريم سعيد')
    await enter(search)
    assert.ok(action(submit))
    await press('Clear search')
    assert.match(words(),/Selected teacher.*مريم سعيد/)
    assert.equal(action('Tutor 11'),undefined)
    data.people=data.people.map(s=>s.id==='twin'?{...s,active:false}:s)
    await show(route)
    assert.equal(action(submit),undefined)
    await type(search,'مريم حمدي')
    await enter(search)
    await press(submit)
    assert.equal(data.registrations[0].assignedTeacher,'t2')
  })

  await suite.test('managers can find one active assignee in either language without Enter assigning work',async()=>{
    data=createSeed()
    data.people.push(...Array.from({length:80},(_,i)=>({...data.people[2],id:'team-'+i,name:'منسّق '+i,nameEn:'Staff '+i})),
      {...data.people[2],id:'old',name:'منسّق 73',nameEn:'Staff 73',active:false})
    const route:Route={name:'work',sub:'assign'}
    await show(route,'manager')
    const search='Find a staff member'
    const before=saves.length
    assert.equal(action('Staff 73'),undefined)
    await type('Task','Review calls')
    await type(search,'Staff 7')
    await enter(search)
    assert.equal(saves.length,before)
    assert.equal(action('Assign task  ·  Staff 73'),undefined)
    await type(search,'منسق ٧٣')
    await enter(search)
    assert.equal(saves.length,before)
    await press('Assign task  ·  Staff 73')
    assert.equal(data.work.find(w=>w.title==='Review calls')?.staffId,'team-73')
    assert.equal(visits.pop()?.id,'team-73')
  })

  await suite.test('a manager moving the selected overdue task sees it on its new date, even on the same route',async()=>{
    data=createSeed()
    const task=data.work[0]
    task.date=plusDays(today(),-2)
    task.title='Reschedule follow-up'
    const route:Route={name:'staffReport',id:task.staffId,sub:'task:'+task.id}
    await show(route,'manager')
    await press('Edit  ·  '+task.title)
    await type('Due date',plusDays(today(),1))
    await press('Assign task  ·  Heba Sami')
    await show(route,'manager')
    assert.match(words(),/Selected task Reschedule follow-up/)
    assert.equal(data.work[0].date,plusDays(today(),1))
    await press('Previous day')
    assert.doesNotMatch(words(),/Reschedule follow-up/)
  })

  await suite.test('a task refresh follows the new due date while protecting an open edit',async()=>{
    data=createSeed()
    const task=data.work[0]
    const route:Route={name:'work',id:task.id,sub:task.date}
    const before=saves.length, nav=visits.length
    await show(route)
    await press('Edit  ·  '+task.title)
    await type('Task','My unsaved wording')
    data.work[0]={...task,title:'Updated elsewhere',date:plusDays(task.date,2)}
    await show(route)
    assert.equal(field('Task')?.value,'My unsaved wording')
    await press('Save task')
    assert.match(words(),/This record changed/)
    assert.equal(saves.length,before)
    await press('Cancel')
    assert.match(words(),/Selected task Updated elsewhere/)
    await press('Edit  ·  Updated elsewhere')
    await type('Due date',plusDays(task.date,3))
    await press('Save task')
    await show(route)
    assert.equal(visits.length,nav)
    assert.match(words(),/Selected task Updated elsewhere/)
  })

  await suite.test('duplicate names stay distinct across the manager directory, staff report and daily queue',async()=>{
    data=createSeed()
    data.people.push({...data.people[2],id:'other-staff',name:'هبة أحمد'})
    data.work=[{...data.work[0],staffId:'other-staff',date:plusDays(today(),-1)}]
    const label='Heba Sami  ·  هبة أحمد'
    const directory:Route={name:'staff'}
    await show(directory,'manager')
    const before=visits.length
    await type('Search by name','Heba')
    await enter('Search by name')
    assert.equal(visits.length,before)
    await press('Profile and report  ·  '+label)
    const report=visits.pop()!
    assert.equal(report.id,'other-staff')
    await show(report,'manager')
    assert.ok(words().includes(label))
    await show(directory,'manager')
    assert.equal(field('Search by name')?.value,'Heba')
    await press('Clear search and filters')
    assert.equal(field('Search by name')?.value,'')
    await show({name:'today'},'manager')
    await press('Review task',label)
    assert.equal(visits.pop()?.id,'other-staff')
  })

  await suite.test('Back protects an application draft and a remote decision keeps the unsaved notes readable',async()=>{
    data=createSeed()
    const route:Route={name:'enrollments',id:data.registrations[0].id,sub:'list'}
    const notes='Contact outcome and notes'
    const before=backs, writes=saves.length
    await show(route)
    await type(notes,'Family asked to call on Thursday')
    await press('Back')
    assert.equal(backs,before)
    await press('Stay here')
    assert.equal(field(notes)?.value,'Family asked to call on Thursday')
    data.registrations[0]={...data.registrations[0],status:'contacted',response:'Family prefers Sunday'}
    await show(route)
    assert.match(words(),/Family prefers Sunday/)
    assert.equal(action('Save contact outcome'),undefined)
    assert.equal(field(notes)?.value,'Family asked to call on Thursday')
    data.registrations[0]={...data.registrations[0],status:'declined',response:'Family withdrew'}
    await show(route)
    assert.match(words(),/Family withdrew/)
    assert.match(words(),/Family asked to call on Thursday/)
    assert.equal(action('Confirm decline'),undefined)
    assert.equal(saves.length,writes)
  })

  await suite.test('returning via the shell restores only edits for this authorised application snapshot',async()=>{
    data=createSeed()
    const list:Route={name:'enrollments'}
    const route:Route={...list,id:data.registrations[0].id,sub:'list'}
    const notes='Contact outcome and notes'
    const before=saves.length
    await show(list)
    await show(route)
    await type(notes,'Thursday evening')
    await show(list)
    await show({...route})
    assert.equal(field(notes)?.value,'Thursday evening')
    assert.match(words(),/Your draft from this session is back/)
    await press('Back')
    await press('Discard and go back')
    await show(list)
    await show(route)
    assert.equal(field(notes)?.value,'')
    await type(notes,'Private edit')
    await show(list)
    await show(route,'coordinator','en',2)
    assert.equal(field(notes)?.value,'')
    await type(notes,'Stale notes')
    await show(list,'coordinator','en',2)
    data.registrations[0]={...data.registrations[0],response:'Received by another coordinator'}
    await show(route,'coordinator','en',2)
    assert.equal(field(notes)?.value,'Received by another coordinator')
    assert.equal(saves.length,before)
  })

  await suite.test('the office Back button discards only explicitly and a saved contact is clean',async()=>{
    data=createSeed()
    const route:Route={name:'enrollments',id:data.registrations[0].id}
    const before=backs
    await show(route)
    await type('Contact outcome and notes','  Agreed next steps  ')
    await press('Save contact outcome')
    await show(route)
    assert.equal(field('Contact outcome and notes')?.value,'Agreed next steps')
    await press('Back')
    assert.equal(backs,before+1)
    await press('Mariam Hamdi')
    await press('Back')
    assert.equal(backs,before+1)
    await press('Discard and go back')
    assert.equal(backs,before+2)
  })

  await suite.test('Enter cannot add a partial match when the exact code belongs to another teacher',async()=>{
    data=createSeed()
    const search='Find a student by name or code'
    data.students[0].code='810202-4'
    await show({name:'createSession'})
    await press('Ahmed El Khatib')
    await type(search,'٨١٠٢٠٢')
    await enter(search)
    assert.equal(action('Remove'),undefined)
    assert.match(words(),/Check the student code/)
    await type(search,'٨١٠٢٠٢-٤')
    await enter(search)
    assert.ok(action('Remove'))
    await press('Remove')
    await press('Mariam Hamdi')
    await type(search,'810202')
    await enter(search)
    assert.ok(action('Remove'))
  })
})
