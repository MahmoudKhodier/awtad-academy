import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {applyBatch} from '../core/records'
import {createSeed,demoActor} from '../core/seed'
import {plusDays,today} from '../core/time'
import type {Academy,Role,ScreenProps} from '../core/types'
import {integrationFor,type IntegrationInput,type IntegrationRequest,type IntegrationStatus} from './client'

test('typed integration call is authenticated and rejects invalid returned snapshots',async()=>{
  const calls:unknown[][]=[]
  const client=integrationFor(async<T>(...args:unknown[])=>{
    calls.push(args)
    return {kind:'saved',actor:{role:'manager',studentIds:[]},data:{revision:2}} as T
  })
  await assert.rejects(client('synthetic',{action:'status'}),/NETWORK/)
  assert.deepEqual(calls,[['integrations',{action:'status'},'synthetic']])
})

// Keep React state and effects active without mounting a native device, browser,
// or any external account. Buttons register only their currently committed props.
test('manager workflows, cancelled confirmations and demo isolation',async t=>{
  const {createRoot}=require('react-dom/client') as {
    createRoot:(target:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}
  }
  const globals=globalThis as Record<string,unknown>
  const restore:(()=>void)[]=[]
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class{}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globals,name)
    Object.defineProperty(globals,name,{value,configurable:true})
    restore.push(()=>{if(old)Object.defineProperty(globals,name,old);else delete globals[name]})
  }
  type Control={label?:string; text?:string; value?:string; onPress?:()=>unknown; disabled?:boolean; onChangeText?:(value:string)=>void}
  const live=new Set<Control>()
  function Button(props:Control) {
    React.useLayoutEffect(()=>{live.add(props);return ()=>{live.delete(props)}},[props])
    return null
  }
  const Group=({children}:React.PropsWithChildren)=>children
  const Txt=({children}:React.PropsWithChildren)=>React.createElement(Button,{text:React.Children.toArray(children).join('')})
  const id=require.resolve('../ui'),old=require.cache[id]
  require.cache[id]={id,filename:id,loaded:true,exports:{Button,Choice:Button,Field:Button,NoticeBox:Button,Txt,Stack:Group,
    Card:Group,Row:Group,Line:()=>null,Section:({action}:{action?:React.ReactNode})=>action??null,c:{}}} as NodeModule
  const {IntegrationCentre,ZoomReview}=require('./index') as typeof import('./index')
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  t.after(async()=>{
    await React.act(async()=>root.unmount())
    if (old) require.cache[id]=old
    else delete require.cache[id]
    restore.forEach(fn=>fn())
  })
  const data=createSeed(),date=plusDays(today(),1)
  data.lessons=[{id:'lesson',title:'حلقة',titleEn:'Synthetic',date,time:'15:00',teacherId:'t1',duration:30,
    studentIds:['s1'],activity:'online',status:'scheduled'}]
  const calls:IntegrationInput[]=[]
  const link={file:'synthetic_file_for_tests',title:'Synthetic book',version:1}
  const status:IntegrationStatus={kind:'status',zoom:true,sheets:true,link,archives:[],attempts:[]}
  const integration:IntegrationRequest=async payload=>{
    calls.push(payload)
    switch(payload.action) {
      case 'status':return status
      case 'meeting':return {kind:'meeting',plan:{date,time:'15:00',host:'host@example.invalid',duration:30,
        topic:'Synthetic class',lessonId:'lesson'},ticket:'create'}
      case 'confirm':return {kind:'saved',action:'meeting',actor:demoActor('manager',data),data,count:1}
      case 'finance':return {kind:'finance',file:link.file,title:link.title,month:date.slice(0,7),rows:[],ticket:'archive'}
      case 'schedule':return {kind:'error',code:'SHEET_OVERLAP',row:4}
      case 'attendance':return {kind:'attendance',month:payload.month,total:1,
        rows:[{lessonId:'lesson',studentId:'s1',attendance:'absent',finding:'conflict',joined:true,review:'check'}]}
      case 'explain':return {kind:'done',action:'explain',at:new Date().toISOString()}
      default:assert.fail('Unplanned request')
    }
  }
  async function render(role:Role,demo:boolean) {
    const p:ScreenProps & {integration:IntegrationRequest}={actor:demoActor(role,data),t:(_a,b)=>b,lang:'en',data,
      route:{name:'tools',sub:'connections'},demo,student:undefined,go(){},back(){},selectStudent(){},toast(){},
      save:async()=>assert.fail('Must not use the generic client to save'),busy:false,integration}
    await React.act(async()=>root.render(React.createElement(IntegrationCentre,p)))
  }
  const text=()=>[...live].map(c=>c.text).join(' ')
  function button(label:string) {
    const match=[...live].find(c=>c.label===label && !c.disabled)
    assert.ok(match?.onPress,'Missing button '+label)
    return match.onPress
  }
  async function press(label:string) {await React.act(async()=>{await button(label)()})}
  for (const role of ['teacher','coordinator','parent','visitor'] as const) {
    await render(role,false)
    assert.equal(live.size,0)
  }
  await render('manager',true)
  for (const label of ['Review attendance','Finance sheet','Import schedule','Zoom links']) await press(label)
  assert.equal(calls.length,0)
  await render('manager',false)
  assert.deepEqual(calls.map(c=>c.action),['status'])
  if (date.slice(0,7)!==today().slice(0,7)) await press('Next')
  await press('Preview creation')
  assert.match(text(),/host@example.invalid/)
  const oldConfirm=button('Create Zoom meeting and save link')
  const back=button('Back without applying')
  await React.act(async()=>{back();await oldConfirm()})
  assert.deepEqual(calls.map(c=>c.action),['status','meeting'])
  await press('Preview creation')
  const confirm=button('Create Zoom meeting and save link')
  await React.act(async()=>{await Promise.all([confirm(),confirm()])})
  assert.equal(calls.filter(c=>c.action==='confirm').length,1)
  assert.match(text(),/Meeting created/)
  await press('Finance sheet')
  await press('Read month from Google')
  assert.match(text(),/No entries will be posted/)
  await press('Back without applying')
  await press('Import schedule')
  await press('Read and preview schedule from Google')
  assert.match(text(),/Row 4.*overlaps/)
  await press('Review attendance')
  await press('Read monthly Zoom reports')
  assert.match(text(),/absent or excused/)
  await press('Add explanation')
  const field=[...live].find(c=>c.label==='Explanation after review')
  assert.ok(field?.onChangeText)
  await React.act(async()=>field.onChangeText!('Checked with teacher'))
  await press('Confirm and save note only')
  assert.deepEqual(calls.at(-1),{action:'explain',ticket:'check',explanation:'Checked with teacher'})
  assert.match(text(),/Checked with teacher/)
  assert.equal(calls.filter(c=>c.action==='confirm').length,1)

  await t.test('a connected manager can ask from a discrepancy after a private note without sharing it or reading Zoom again',async()=>{
    const before=calls.length
    const past=plusDays(today(),-2)
    let school:Academy={...data,lessons:[{...data.lessons[0],studentIds:['s1','s6'],date:past,status:'complete'}]}
    const props:ScreenProps={demo:false,actor:demoActor('manager',school),data:school,lang:'en',t:(_a,b)=>b,
      route:{name:'tools',sub:'connections'},student:undefined,busy:false,go(){},back(){},selectStudent(){},toast(){},
      save:async changes=>{school=applyBatch(school,changes);return true},
      integration:async payload=>{
        if(payload.action!=='attendance')return integration(payload)
        calls.push(payload)
        return {kind:'attendance',month:payload.month,total:1,rows:[
          {lessonId:'lesson',studentId:'s1',attendance:'absent',finding:'conflict',joined:true,
            explanation:'Private note for managers',reviewer:'m1'},
          {lessonId:'lesson',studentId:'s6',attendance:'present',finding:'consistent',joined:true}
        ]}
      }}
    await React.act(async()=>root.render(React.createElement(IntegrationCentre,{...props,key:'connected'})))
    await press('Review attendance')
    if (past.slice(0,7)!==today().slice(0,7)) await press('Previous')
    assert.deepEqual(calls.slice(before).map(c=>c.action),['status'])
    await press('Read monthly Zoom reports')
    assert.match(text(),/Private note for managers/)
    assert.equal([...live].filter(c=>c.label==='Ask the teacher').length,1)
    await press('Ask the teacher')
    await press('Send question in Awtad')
    const questions=school.entries.filter(e=>e.kind==='zoomClarification')
    assert.equal(questions.length,1)
    assert.deepEqual(Object.keys(questions[0].fields).sort(),['date','duration','lessonId','question','state','time'])
    assert.doesNotMatch(JSON.stringify(questions),/Private note|example\.invalid/)
    await React.act(async()=>root.render(React.createElement(ZoomReview,{...props,data:school,actor:demoActor('teacher',school)})))
    assert.match(text(),/Did the student attend/)
    assert.doesNotMatch(text(),/Private note for managers/)
    assert.deepEqual(calls.slice(before).map(c=>c.action),['status','attendance'])
  })

  await t.test('local manager and teacher can finish a private bilingual review with no provider calls',async()=>{
    const before=calls.length
    const past=plusDays(today(),-2)
    let school:Academy={...data,lessons:[{...data.lessons[0],date:past,status:'complete'}]}
    let fail=false
    const writes:number[]=[]
    const save:ScreenProps['save']=async changes=>{
      writes.push(changes.length)
      if (fail) return false
      school=applyBatch(school,changes)
      return true
    }
    async function show(role:Role,teacherScreen=role!=='manager',ar=false) {
      const props:ScreenProps={demo:true,actor:demoActor(role,school),data:school,lang:ar?'ar':'en',t:(a,b)=>ar?a:b,
        route:{name:'tools',sub:teacherScreen?'zoomReview':'connections'},student:undefined,busy:false,
        go(){},back(){},selectStudent(){},toast(){},save,integration}
      await React.act(async()=>root.render(React.createElement(teacherScreen?ZoomReview:IntegrationCentre,props)))
    }
    const input=(label:string)=>[...live].find(field=>field.label===label)
    async function type(label:string,value:string) {
      const control=input(label)
      assert.ok(control?.onChangeText,'Missing field '+label)
      await React.act(async()=>control.onChangeText!(value))
    }
    await show('manager')
    await press('Review attendance')
    if (past.slice(0,7)!==today().slice(0,7)) await press('Previous')
    await press('Ask the teacher')
    assert.match(input('Question for the teacher')?.value??'',/verify attendance/)
    await type('Question for the teacher','Did they join?')
    const cancelledSend=button('Send question in Awtad')
    await press('Back')
    await React.act(async()=>{await cancelledSend()})
    assert.deepEqual(writes,[])
    await press('Ask the teacher')
    assert.equal(input('Question for the teacher')?.value,'Did they join?')
    await press('Send question in Awtad')
    await show('manager')
    assert.ok(input('Awaiting teacher · 1'))
    assert.equal(input('Ask the teacher'),undefined)
    await press('Withdraw question')
    await press('Back')
    assert.deepEqual(writes,[1])
    for (const role of ['visitor','manager','coordinator','parent'] as const) {
      await show(role,true)
      assert.equal(live.size,0)
    }
    await show('teacher',true,true)
    assert.match(text(),/Did they join\?/)
    assert.doesNotMatch(text(),/Checked with teacher|example.invalid|999999/)
    assert.equal(input('إرسال الرد للمدير')?.disabled,true)
    await type('توضيحك للمدير','حضر بعد البداية.')
    fail=true
    await press('إرسال الرد للمدير')
    assert.match(text(),/لم يُحفظ/)
    assert.equal(input('توضيحك للمدير')?.value,'حضر بعد البداية.')
    fail=false
    const submit=button('إرسال الرد للمدير')
    await React.act(async()=>{await Promise.all([submit(),submit()])})
    assert.deepEqual(writes,[1,1,1])
    await show('teacher')
    assert.match(text(),/No attendance questions/)
    assert.doesNotMatch(text(),/حضر بعد البداية/)
    await show('manager')
    await press('Review attendance')
    assert.match(text(),/حضر بعد البداية/)
    await press('Ask again')
    assert.equal(input('Close and archive'),undefined)
    await type('Question for the teacher','How late?')
    await press('Send question in Awtad')
    assert.equal(writes.at(-1),2)
    await show('teacher')
    assert.match(text(),/How late\?/)
    assert.doesNotMatch(text(),/حضر بعد البداية|Did they join/)
    await type('Your reply to the manager','Five minutes.')
    await press('Send reply to manager')
    await show('manager')
    await press('Review attendance')
    assert.match(text(),/Five minutes/)
    await press('Close and archive')
    await show('manager')
    if (past.slice(0,7)!==today().slice(0,7)) await press('Previous')
    assert.match(text(),/previous question for this lesson is in the archive/)
    assert.ok(input('Ask again'))
    await press('Archive · 2')
    assert.match(text(),/Five minutes/)
    assert.match(text(),/حضر بعد البداية/)
    await type('Find a name, question or reply','البدايه')
    assert.match(text(),/حضر بعد البداية/)
    assert.doesNotMatch(text(),/Five minutes/)
    assert.deepEqual(writes,[1,1,1,2,1,1])
    assert.equal(calls.length,before)
  })
})
