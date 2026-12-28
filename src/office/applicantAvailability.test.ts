import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { createDemo, demoActor } from '../core/seed'
import type { Entry, Lesson, Registration, ScreenProps } from '../core/types'
import { applicantAvailability } from './applicantTimes'

const now = new Date('2027-01-03T15:00:00Z') // Sunday 17:00 Cairo
const item:Registration = {id:'application',name:'Applicant',age:9,guardian:'Guardian',phone:'000000000',
  email:'',activity:'online',branch:'',level:'',notes:'',preferredDays:['الأحد','Wednesday'],
  preferredTime:'١٨:٠٠',createdAt:now.toISOString(),status:'contacted',assignedTeacher:'teacher'}
const lesson:Lesson = {id:'lesson',activity:'online',date:'2027-01-03',time:'18:20',duration:15,teacherId:'teacher',
  studentIds:['pupil'],title:'private lesson',titleEn:'',status:'scheduled'}

function slot(day:string,time:string,duration='60'):Entry {
  return {id:day+time,staffId:'teacher',authorId:'teacher',createdAt:now.toISOString(),kind:'slot',fields:{day,time,duration,active:'1'}}
}
function fixture():ScreenProps {
  return {
    route:{name:'enrollments',id:item.id},lang:'en',t:(_,en)=>en,demo:true,busy:false,student:undefined,
    actor:{id:'staff',role:'coordinator',name:'Staff',studentIds:[]},
    data:{revision:0,registrations:[item],students:[],lessons:[],subscriptions:[],entries:[slot('0','17:30'),slot('3','20:30')],
      evaluations:[],notices:[],work:[],plan:[],progress:[],tickets:[],people:[
        {id:'staff',role:'coordinator',name:'Staff',nameEn:'',active:true},
        {id:'teacher',role:'teacher',name:'معلّم',nameEn:'Selected teacher',active:true},
      ]},
    save:async()=>assert.fail('unexpected write'),go:()=>assert.fail('unexpected navigation'),back(){},toast(){},selectStudent(){},
  }
}
function checks(p:ScreenProps,request=item,at=now) {
  const result = applicantAvailability(p,request,'teacher',at)
  assert.equal(result.state,'checked')
  return result.checks
}

function withProposal() {
  const p = fixture()
  p.actor.studentIds.push('pupil')
  p.data.students.push({id:'pupil',name:'Private name',nameEn:'',code:'private-code',email:'',
    teacherId:'teacher',activity:'online',branch:'North',level:''})
  p.data.lessons.push(lesson)
  p.data.tickets.push({id:'private-ticket',studentId:'pupil',lessonId:lesson.id,kind:'change',changeType:'temporary',
    status:'pending',message:'private reason',submittedBy:'private-guardian',createdAt:now.toISOString(),
    requestedDate:'2027-01-06',requestedTime:'20:30'})
  return p
}

test('each next Cairo date is distinct, and a published interval is clipped by the next lesson',()=>{
  const p = fixture()
  p.data.lessons.push(lesson,{...lesson,time:'17:45'},{...lesson,time:'18:00',status:'cancelled'},
    {...lesson,time:'18:00',teacherId:'other'})
  assert.deepEqual(checks(p,{...item,preferredDays:[...item.preferredDays,'SUNDAY']}),[
    {date:'2027-01-03',state:'open',minutes:20},
    {date:'2027-01-06',state:'outside',alternative:'20:30'},
  ])
  assert.deepEqual(checks(p,item,new Date('2027-01-03T16:00:00Z'))[1],{date:'2027-01-10',state:'open',minutes:30})
  p.data.lessons.push({...lesson,date:'2027-01-06',time:'20:45'})
  assert.equal(checks(p)[1].alternative,undefined)
})

test('missing hours, unpublished slots, branch visibility and visible conflicts stay distinct',()=>{
  const p = fixture()
  p.data.entries = [{...slot('0','18:00'),recipientId:'other'},slot('3','18:00','0'),{...slot('0','18:00'),staffId:'other'},
    {...slot('3','18:00'),fields:{...slot('3','18:00').fields,active:'0'}}]
  assert.deepEqual(checks(p).map(c=>c.state),['unpublished','unpublished'])
  p.data.entries.push(slot('0','18:00'),slot('3','18:00'))
  p.actor.branchScope='North'
  p.data.lessons.push({...lesson,time:'17:55'})
  assert.deepEqual(checks(p).map(c=>c.state),['busy','limited'])
  p.data.people[1].active=false
  assert.equal(applicantAvailability(p,item,'teacher',now).state,'inactive')
})

test('overnight lessons and pending booking holds count, but expired holds do not',()=>{
  const p = fixture()
  p.data.entries.push(slot('0','00:00'))
  p.data.lessons.push({...lesson,date:'2027-01-02',time:'23:55'})
  assert.equal(checks(p,{...item,preferredTime:'00:05'},new Date('2027-01-02T16:00:00Z'))[0].state,'busy')
  p.data.tickets.push({id:'hold',studentId:'pupil',kind:'change',status:'pending',message:'',submittedBy:'guardian',
    createdAt:now.toISOString(),duration:30,booking:{kind:'hold',teacherId:'teacher',sourceDate:lesson.date,
      sourceTime:'18:00',minutes:30,occurrences:[{date:lesson.date,time:'18:00'}]}})
  assert.equal(checks(p)[0].state,'busy')
  p.data.tickets[0].createdAt='2026-12-31T12:00:00Z'
  assert.equal(checks(p)[0].state,'open')
})

test('free text and incomplete preferences never produce guesses',()=>{
  const p = fixture()
  for (const patch of [{preferredDays:[]},{preferredDays:['الأحد','Weekends']},{preferredTime:'after 6'},
    {preferredTime:'18:00–19:00'},{preferredTime:''},{preferredTime:'24:00'}]) {
    assert.equal(applicantAvailability(p,{...item,...patch},'teacher',now).state,'clarify')
  }
  assert.equal(applicantAvailability(p,item,'',now).state,'choose')
})

test('the demo coordinator can verify both requested dates before acceptance without changing the application',()=>{
  const data = createDemo(now)
  const actor = demoActor('coordinator',data)
  const original = structuredClone(data.registrations)
  const result = applicantAvailability({data,actor},data.registrations[0],'t2',now)
  assert.equal(result.state,'checked')
  assert.equal(result.time,'18:00')
  assert.deepEqual(result.checks,[
    {date:'2027-01-03',state:'busy',alternative:'20:30'},
    {date:'2027-01-06',state:'busy',alternative:'14:00'},
  ])
  assert.deepEqual(data.registrations,original)
})

test('the demo Sunday alternative needs review until the family decision, without reserving a lesson',()=>{
  const at = new Date('2026-12-23T14:00:00Z')
  const data = createDemo(at)
  const actor = demoActor('coordinator',data)
  const sunday = ()=>{
    const result = applicantAvailability({data,actor},data.registrations[0],'t2',at)
    assert.equal(result.state,'checked')
    return result.checks.find(c=>c.date==='2026-12-27')
  }
  const original = structuredClone(data)
  const proposal = {id:'req1',date:'2026-12-27',time:'20:30'}
  assert.deepEqual(sunday(),{date:proposal.date,state:'outside',alternative:proposal.time,pending:[proposal]})
  assert.deepEqual(data,original)
  data.tickets[0].status='rejected'
  assert.deepEqual(sunday(),{date:proposal.date,state:'outside',alternative:proposal.time})
  data.tickets[0].status='approved'
  Object.assign(data.lessons.find(l=>l.id===data.tickets[0].lessonId)!,{date:proposal.date,time:proposal.time})
  assert.equal(sunday()?.alternative,undefined)
})

test('proposal overlap uses the source duration, the next booking and half-open Cairo intervals',()=>{
  const p = withProposal()
  const ticket = p.data.tickets[0]
  Object.assign(ticket,{requestedDate:lesson.date,requestedTime:'17:50'})
  const second = {...ticket,id:'second',kind:'makeup' as const,requestedTime:'18:19'}
  p.data.tickets.push(second,{...ticket,id:'ends-at-start',requestedTime:'17:45'},
    {...ticket,id:'after-booking',requestedTime:'18:20'},{...ticket,id:'other-date',requestedDate:'2027-01-10'})
  assert.deepEqual(checks(p)[0],{date:lesson.date,state:'pending',pending:[
    {id:ticket.id,date:lesson.date,time:'17:50'},{id:second.id,date:lesson.date,time:'18:19'}]})
  ticket.status='cancelled'
  second.status='approved'
  assert.deepEqual(checks(p)[0],{date:lesson.date,state:'open',minutes:20})
  ticket.status='pending'
  ticket.requestedTime='17:45'
  ticket.duration=20
  assert.equal(checks(p)[0].state,'pending')
  p.data.lessons.push({...lesson,id:'busy',time:'18:00'})
  assert.equal(checks(p)[0].state,'busy')
  assert.equal(checks(p)[0].pending,undefined)
})

test('only visible, linked scheduling requests can lead to staff review',()=>{
  const p = withProposal()
  const ticket = p.data.tickets[0]
  for (const patch of [{requestedTime:undefined},{requestedTime:'later'},{kind:'excuse' as const},
    {studentId:'other'},{lessonId:'missing'},{requestedDate:'2027-01-13'},{status:'cancelled' as const}]) {
    p.data.tickets=[{...ticket,...patch}]
    assert.equal(checks(p)[1].pending,undefined)
  }
  p.data.tickets=[ticket]
  p.data.lessons[0]={...lesson,teacherId:'another'}
  assert.equal(checks(p)[1].pending,undefined)
  p.data.lessons=[lesson]
  p.actor.studentIds=[]
  assert.equal(checks(p)[1].pending,undefined)
  p.actor.studentIds=['pupil']
  p.actor.branchScope='South'
  assert.deepEqual(checks(p)[1],{date:'2027-01-06',state:'limited'})
  p.actor.role='teacher'
  assert.equal(applicantAvailability(p,item,'teacher',now).state,'inactive')
})

test('bilingual intake hides family details and opens review only on an explicit action, guarding unsaved edits',t=>{
  t.mock.timers.enable({apis:['Date'],now:now.getTime()})
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function replace(name:string,exports:unknown) {
    const id = require.resolve(name)
    const old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{ if (old) require.cache[id] = old; else delete require.cache[id] })
  }
  let width = 320
  replace('react-native',Object.create(require('react-native-web'),{
    useWindowDimensions:{value:()=>({width,height:768,scale:1,fontScale:1})},
  }))
  replace('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  replace('react-native-svg',{__esModule:true,default:()=>null,G:()=>null,Path:()=>null})
  const ui = require('../ui') as typeof import('../ui')
  const reviews:(()=>void)[]=[]
  replace('../ui',{...ui,Button(props:React.ComponentProps<typeof ui.Button>) {
    if (/^(Review request|مراجعة الطلب)/.test(props.label)) reviews.push(props.onPress)
    return React.createElement(ui.Button,props)
  }})
  const {Enrollments} = require('./intake') as typeof import('./intake')
  const {ApplicantAvailability} = require('./ApplicantAvailability') as typeof import('./ApplicantAvailability')
  const p = withProposal()
  const visits:unknown[]=[]
  p.go=(...args)=>{visits.push(args)}
  for (width of [320,390,1366]) for (const lang of ['ar','en'] as const) {
    const ar = lang==='ar'
    p.lang=lang
    p.t=(a,b)=>ar?a:b
    const render = (id?:string)=>renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},
      React.createElement(Enrollments,{...p,route:{name:'enrollments',id}})))
    const list = render()
    assert.doesNotMatch(list,ar?/ابدأ هنا/:/Start here/)
    p.data.registrations.push({...item,id:'second-application',status:'pending'})
    try {
      assert.match(render(),ar?/ابدأ هنا/:/Start here/)
    } finally { p.data.registrations.pop() }
    assert.match(list,ar?/متابعة التسجيل/:/Review application/)
    const form=render(item.id)
    assert.match(form,ar?/بتوقيت القاهرة/:/Cairo time/)
    assert.match(form,ar?/الأحد/:/Sunday/)
    assert.match(form,ar?/الأربعاء/:/Wednesday/)
    assert.match(form,ar?/مراجعة القبول والمواعيد/:/Review admission and times/)
    assert.match(form,ar?/قبول وإنشاء ملف/:/Accept and create profile/)
    assert.match(form,ar?/طلب أسرة قيد المراجعة. لم يُحجز الموعد/:/Pending family request. No reservation yet/)
    assert.match(form,ar?/aria-label="مراجعة الطلب[^"]*الأربعاء[^"]*8:30 م"/:/aria-label="Review request[^"]*Wednesday[^"]*8:30 PM"/)
    assert.doesNotMatch(form,/private|pupil|Open alternative|بديل متاح/i)
    assert.deepEqual(visits,[])
    assert.equal(reviews.length,1)
    reviews.pop()!()
    assert.deepEqual(visits.splice(0),[['requests',{id:'private-ticket'}]])
    renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},
      React.createElement(ApplicantAvailability,{p,item,teacher:'teacher',edited:true})))
    reviews.pop()!()
    assert.deepEqual(visits,[])
  }
})
