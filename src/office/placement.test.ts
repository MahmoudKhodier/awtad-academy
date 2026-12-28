import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { plusDays, today, weekday } from '../core/time'
import type { Academy, Entry, Lesson, Person, Registration, Role, Route, ScreenProps } from '../core/types'
import { facultyOpening, findPlacements, initialSearch, placementChanges, scheduleOn, type OpeningSearch } from './placement'

const first = '2027-01-02'
const second = plusDays(first,2)
const now = {date:plusDays(first,-1),time:'17:00'}
const createdAt = first+'T10:00:00.000Z'
const pair:OpeningSearch = {...initialSearch(first),mode:'two',first:{date:first,from:'09:10',to:'10:40'},
  second:{date:second,from:'15:30',to:'16:30'}}
const lesson:Lesson = {id:'',teacherId:'a',studentIds:['pupil'],title:'Lesson',titleEn:'',status:'scheduled',
  date:first,time:'09:10',duration:30,activity:'online'}
const request:Registration = {id:'application-ab12',name:'Applicant',age:10,guardian:'Guardian',phone:'00000000',email:'',
  status:'pending',activity:'online',preferredDays:[],preferredTime:'',branch:'',notes:'',level:'',createdAt}

function slot(staffId:string,date:string,time:string,duration='90'):Entry {
  return {kind:'slot',id:staffId+date+time,authorId:staffId,staffId,createdAt,
    fields:{active:'1',day:String(weekday(date)),time,duration}}
}
function profile(staffId:string,gender:string):Entry {
  return {kind:'faculty',id:'profile-'+staffId,authorId:staffId,staffId,createdAt,fields:{gender}}
}
function fixture(role:Role='coordinator'):ScreenProps {
  const teacher:Person = {role:'teacher',id:'a',name:'أمل',nameEn:'Amal',active:true}
  const data:Academy = {
    people:[teacher,{...teacher,id:'b',name:'ب',nameEn:'B'},{...teacher,id:'c',name:'ج',nameEn:'C'},
      {...teacher,id:'inactive',active:false},{...teacher,id:'coordinator',role:'coordinator'},{...teacher,id:'manager',role:'manager'}],
    entries:[profile('a','female'),profile('b','male'),slot('a',first,'09:00','120'),slot('a',second,'15:00'),
      slot('b',first,'09:00'),slot('c',second,'15:00'),slot('inactive',first,'09:00'),slot('inactive',second,'15:00')],
    students:[{id:'pupil',name:'Pupil',nameEn:'',teacherId:'a',code:'S1',branch:'',activity:'online',level:'',email:''}],
    registrations:[request,{...request,status:'accepted',id:'application-closed45'}],
    revision:0,lessons:[],plan:[],tickets:[],subscriptions:[],progress:[],notices:[],work:[],evaluations:[],
  }
  return {data,lang:'en',actor:{role,id:role,name:'Staff',studentIds:[]},route:{name:'schedule'},t:(_,en)=>en,
    busy:false,demo:true,student:undefined,save:async () => assert.fail('unexpected save'),go:()=>assert.fail('unexpected navigation'),
    back(){},toast(){},selectStudent(){}}
}
function picks(p:ScreenProps) {
  return findPlacements(p,pair,now).teachers[0].days.map(day => day.slots[0])
}

test('intersects teacher IDs across independent windows, clipping at boundaries and subtracting bookings',() => {
  const p = fixture()
  p.data.entries.push({...slot('a',first,'09:00','120'),id:'duplicate'})
  p.data.lessons.push({...lesson,id:'busy',time:'09:35',duration:25},
    {...lesson,id:'cancelled',date:second,time:'15:30',status:'cancelled'})
  const result = findPlacements(p,pair,now)
  assert.deepEqual(result.days,[{date:first,count:2},{date:second,count:2}])
  assert.deepEqual(result.teachers.map(r => r.id),['a'])
  assert.deepEqual(result.teachers[0].days.map(d => d.slots.map(s => s.time)),[['10:00'],['15:30','16:00']])
  p.data.lessons.push({...lesson,id:'later',date:second,time:'15:30',duration:60})
  assert.deepEqual(findPlacements(p,pair,now).teachers,[])
  assert.deepEqual(findPlacements(p,{...pair,mode:'one'},now).teachers.map(r => r.id),['b','a'])
})

test('week counts distinct teachers and intersects selected dates, names and newest declared gender',() => {
  const p = fixture('manager')
  const week:OpeningSearch = {...initialSearch(first),mode:'week'}
  const found = (patch:Partial<OpeningSearch>) => findPlacements(p,{...week,...patch},now).teachers.map(r => r.id)
  assert.deepEqual(findPlacements(p,week,now).days.map(d => d.count),[2,0,2,0,0,0,0])
  assert.deepEqual(found({}),['a','b','c'])
  assert.deepEqual(found({days:[first,second]}),['a'])
  assert.deepEqual(found({days:[first,plusDays(first,1)]}),[])
  assert.deepEqual(found({query:' امل '}),['a'])
  assert.deepEqual(found({query:'AMAL',gender:'female'}),['a'])
  assert.deepEqual(found({gender:'male'}),['b'])
  p.data.entries.push({...profile('a',''),id:'edited',updatedAt:'2027-01-03T10:00:00.000Z'})
  assert.deepEqual(found({gender:'female'}),[])
  assert.deepEqual(found({query:'Amal'}),['a'])
})

test('rejects incomplete, equal or reversed windows and excludes the current minute and overnight bookings',() => {
  const p = fixture()
  for (const patch of [{date:first},{date:'2027-02-29'},{from:'15:0'},{from:'16:11'},{to:'10:00'},{to:'24:01'}])
    assert.ok(findPlacements(p,{...pair,second:{...pair.second,...patch}},now).error)
  for (const duration of ['0','-1','1e2','721','1.5',''])
    assert.ok(findPlacements(p,{...pair,duration},now).error)
  assert.deepEqual(findPlacements(p,pair,{date:first,time:'10:10'}).teachers,[])
  p.data.entries.push(slot('a',first,'00:00','60'))
  p.data.lessons.push({...lesson,id:'night',date:now.date,time:'23:50',duration:40})
  const early = findPlacements(p,{...pair,first:{date:first,from:'00:00',to:'01:00'}},now)
  assert.deepEqual(early.teachers[0].days[0].slots.map(s => s.time),['00:30'])
})

test('the schedule check includes other teachers, all statuses and overnight lessons only while they cross midnight',() => {
  const overnight = {...lesson,id:'overnight',date:now.date,time:'23:45'}
  const all = [{...lesson,id:'cancelled',status:'cancelled' as const},{...lesson,id:'other',teacherId:'b',time:'14:30'},
    overnight,{...overnight,id:'midnight',duration:15},{...lesson,id:'different',date:second}]
  assert.deepEqual(scheduleOn(all,[first]).map(l => l.id),['overnight','cancelled','other'])
})

test('faculty links require the exact live slot, weekday and future date, even with an identical replacement',() => {
  const p = fixture()
  const entry = slot('a',first,'09:00','120')
  const s = facultyOpening(p,entry.id,first,now)
  assert.ok(s)
  assert.deepEqual([s.teacherId,s.date,s.time,s.duration],['a',first,'09:00',120])
  p.data.entries.push(slot('a',second,'09:00','120'))
  assert.equal(facultyOpening(p,entry.id,second,now),undefined)
  assert.equal(facultyOpening(p,entry.id,first,{date:first,time:'09:00'}),undefined)
  p.data.entries.push({...entry,id:'replacement'})
  p.data.entries.find(e => e.id === entry.id)!.fields.active = '0'
  assert.equal(facultyOpening(p,entry.id,first,now),undefined)
  assert.equal(typeof placementChanges(p,{...lesson,time:s.time,duration:s.duration},[s],1,true,()=> 'new',now),'string')
})

test('only active office actors can find or book proposals',() => {
  const allowed = fixture()
  const selection = picks(allowed)
  for (const role of ['parent','visitor','teacher','coordinator','manager'] as const) {
    const p = fixture(role)
    if (role === 'teacher') p.actor.id = 'a'
    if (role === 'manager' || role === 'coordinator') p.data.people.find(s => s.id === role)!.active = false
    assert.deepEqual(findPlacements(p,pair,now).teachers,[])
    assert.equal(facultyOpening(p,slot('a',first,'09:00').id,first,now),undefined)
    assert.equal(typeof placementChanges(p,lesson,selection,1,true,()=> 'new',now),'string')
  }
})

test('a confirmed pair creates one atomic lesson batch without transfers and rechecks both dates',() => {
  const p = fixture()
  const selection = picks(p)
  let serial = 0
  const save = (confirmed=true) => placementChanges(p,lesson,selection,1,confirmed,()=>'new-'+(++serial),now)
  assert.equal(typeof save(false),'string')
  assert.equal(serial,0)
  const batch = save()
  assert.ok(Array.isArray(batch))
  assert.deepEqual(batch.map(m => m.collection === 'lessons' && [m.record.date,m.record.time,m.record.studentIds]),
    [[first,'09:10',['pupil']],[second,'15:30',['pupil']]])
  assert.equal(p.data.lessons.length,0)
  assert.equal(typeof placementChanges(p,lesson,selection,1,true,()=> 'repeat',now),'string')
  assert.equal(typeof placementChanges(p,lesson,[selection[0],selection[0]],1,true,()=> 'repeat',now),'string')
  p.data.lessons.push({...lesson,id:'newer',date:second,time:'15:40',teacherId:'b'})
  assert.equal(typeof save(),'string') // Student conflict with another teacher.
  p.data.lessons[0].teacherId = 'a'
  p.data.lessons[0].studentIds = ['other']
  assert.equal(typeof save(),'string') // Teacher conflict with another student.
  p.data.lessons = []
  p.data.students[0].teacherId = 'b'
  assert.equal(typeof save(),'string')
  p.data.students[0].teacherId = 'a'
  p.data.entries.find(e => e.id === slot('a',second,'15:00').id)!.fields.active = '0'
  assert.equal(typeof save(),'string')
})

test('a single selected time still requires confirmation and rechecks later weekly conflicts',() => {
  const p = fixture()
  const one = picks(p).slice(0,1)
  let id = 0
  const save = (confirmed:boolean,count:number) => placementChanges(p,lesson,one,count,confirmed,()=> 'id-'+(++id),now)
  assert.equal(typeof save(false,1),'string')
  assert.ok(Array.isArray(save(true,1)))
  p.data.lessons.push({...lesson,id:'existing',date:plusDays(first,7)})
  assert.equal(typeof save(true,2),'string')
  assert.equal(typeof placementChanges(p,lesson,one,1,true,()=> 'existing',now),'string')
})

test('active holds block office suggestions, faculty links and subsequent weeks without changing the stored schedule',()=>{
  const p = fixture()
  const chosen = picks(p)[0]
  const entry = slot('a',first,'09:00','120')
  const held = {
    id:'hold',studentId:'pupil',kind:'change' as const,status:'pending' as const,message:'',submittedBy:'guardian',
    createdAt:now.date+'T14:00:00.000Z',duration:30,booking:{
      kind:'hold' as const,teacherId:'a',sourceDate:first,sourceTime:'09:10',minutes:30,
      occurrences:[{date:first,time:'09:10'}],
    },
  }
  p.data.tickets=[held]
  assert.equal(facultyOpening(p,entry.id,first,now),undefined)
  const times = () => findPlacements(p,pair,now).teachers[0].days[0].slots.map(s=>s.time)
  assert.deepEqual(times(),['09:40','10:10'])
  held.booking.occurrences[0].date = plusDays(first,7)
  let next = 0
  assert.match(String(placementChanges(p,lesson,[chosen],2,true,()=>String(++next),now)),/2027-01-09/)
  assert.equal(next,0)
  held.createdAt='2026-12-25T15:30:00.000Z'
  held.booking.occurrences[0].date = first
  assert.ok(facultyOpening(p,entry.id,first,now))
  assert.deepEqual(times(),['09:10','09:40','10:10'])
  assert.ok(Array.isArray(placementChanges(p,lesson,[chosen],2,true,()=>String(++next),now)))
  assert.equal(p.data.lessons.length,0)
  p.data.entries.find(e=>e.id===entry.id)!.recipientId='someone'
  assert.equal(facultyOpening(p,entry.id,first,now),undefined)
  assert.deepEqual(findPlacements(p,pair,now).teachers,[])
})

test('office intake, openings and faculty hand-off render in both languages with synthetic data',t => {
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function replace(name:string,exports:unknown) {
    const id = require.resolve(name)
    const old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    t.after(() => { if (old) require.cache[id] = old; else delete require.cache[id] })
  }
  let width = 320
  replace('react-native',Object.create(require('react-native-web'),{
    useWindowDimensions:{value:() => ({width,height:768,scale:1,fontScale:1})},
  }))
  replace('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  replace('react-native-svg',{__esModule:true,default:()=>null,G:()=>null,Path:()=>null})
  const ui = require('../ui') as typeof import('../ui')
  const {OfficeScreen} = require('./index') as typeof import('./index')
  const {PlacementSearch} = require('./placementSearch') as typeof import('./placementSearch')
  const {findApplications} = require('./intake') as typeof import('./intake')
  const p = fixture()
  assert.deepEqual(findApplications(p,'open',' Application-AB١٢ ').items,[request])
  assert.equal(findApplications(p,'open','closed45').items.length,0)
  assert.equal(findApplications(p,'open','APPLICATION-CLOSED45').exact?.status,'accepted')
  assert.equal(findApplications(p,'closed','closed45').items.length,1)
  assert.equal(findApplications(p,'open','Guardian').items.length,1)
  const date = plusDays(today(),1)
  const link = slot('a',date,'13:25','35')
  p.data.entries.push(link)
  const render = (route:Route) => renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:p.lang},
    React.createElement(OfficeScreen,{...p,route})))
  for (width of [320,390,1366]) for (const lang of ['ar','en'] as const) {
    p.lang = lang
    p.t = (ar,en) => lang === 'ar' ? ar : en
    const dashboard = render({name:'today'})
    assert.match(dashboard,lang === 'ar' ? /مراجعة الإيصالات.*قيد المراجعة · 0/ : /Receipt review.*Pending · 0/)
    const review = render({name:'enrollments',id:request.id})
    assert.match(review,/application-ab12/)
    assert.match(review,lang === 'ar' ? /مرجع الطلب/ : /Request reference/)
    assert.match(render({name:'schedule',sub:'open'}),lang === 'ar' ? /خريطة الأسبوع/ : /Week map/)
    const next = plusDays(date,7)
    const twoDays = {...initialSearch(date),mode:'two' as const,second:{...pair.second,date:next,from:'13:00',to:'14:00'}}
    const form = renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},
      React.createElement(PlacementSearch,{p,value:twoDays,change(){},choose(){}})))
    assert.match(form,lang === 'ar' ? /اليوم الثاني/ : /Second day/)
    assert.match(form,lang === 'ar' ? /مراجعة الحصة/ : /Review lesson/)
    const create = render({name:'createSession',id:link.id,sub:date})
    assert.match(create,/13:25/)
    assert.match(create,lang === 'ar' ? /راجعت الطلاب والمواعيد/ : /I checked students and dates/)
    assert.match(create,/aria-disabled="true"/)
    assert.match(render({name:'createSession',id:'pupil'}),/S1/)
    assert.doesNotMatch(render({name:'createSession',id:'missing',sub:date}),/S1/)
  }
  p.actor = fixture('parent').actor
  assert.doesNotMatch(render({name:'enrollments',id:request.id}),/application-ab12/)
  assert.doesNotMatch(render({name:'schedule',sub:'open'}),/Week map/)
})
