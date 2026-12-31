import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import type { Lang, Role, Route, ScreenProps } from '../core/types'
import { appoint, schedule, splitAmount } from './model'
import { search } from './planner'

test('Arabic and English student, teacher and coordinator screens, mobile and desktop',async t=>{
  const now=new Date('2026-12-10T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now})
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name)
    const original=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{if (original) require.cache[id]=original;else delete require.cache[id]})
  }
  let width=320
  mock('react-native',{...require('react-native-web'),useWindowDimensions:()=>({width,height:700,scale:1,fontScale:1})})
  mock('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  const {Language}=require('../ui') as typeof import('../ui')
  const {Roster,StudentScreen}=require('../office/students') as typeof import('../office/students')
  const {StaffReport}=require('../office/staff') as typeof import('../office/staff')
  const data=createSeed(now)
  const student=data.students[1]
  const manager=demoActor('manager',data)
  data.entries.push(appoint(manager,'t1','a1',now))
  const transfer:Route={name:'student',id:student.id,sub:'transfer'}
  function render(route:Route,lang:Lang,role:Role) {
    const props:ScreenProps={data,actor:demoActor(role,data),student,route,lang,t:(ar,en)=>lang==='ar'?ar:en,
      go(){},back(){},busy:false,demo:true,selectStudent(){},toast(){},save:async()=>assert.fail('Unexpected save')}
    const Screen=route.name==='roster' ? Roster : route.name==='student' ? StudentScreen : StaffReport
    return renderToStaticMarkup(React.createElement(Language.Provider,{value:lang},React.createElement(Screen,props)))
  }
  for (width of [320,1280]) {
    for (const lang of ['ar','en'] as const) {
      const ar=lang==='ar'
      const html=render(transfer,lang,'manager')
      assert.match(html,ar?/مراجعة النقل/:/Review transfer/)
      assert.match(html,ar?/تسجيل تقسيم الأجر/:/Record a salary split/)
      assert.doesNotMatch(render(transfer,lang,'coordinator'),/salary split|تقسيم الأجر/)
      const report=render({name:'staffReport',id:'t1'},lang,'manager')
      assert.match(report,ar?/حفظ الإداري المسؤول/:/Save coordinator/)
      const roster=render({name:'roster',sub:'responsibilities'},lang,'coordinator')
      assert.match(roster,ar?/أحمد الخطيب/:/Ahmed El Khatib/)
      assert.match(roster,ar?/يونس طارق/:/Younes Tarek/)
      assert.doesNotMatch(roster,/ليلى طارق|Leila Tarek/)
    }
  }
  const date='2026-12-11'
  const choice=search(data,student,date,now).choices[0]
  data.entries.push(...schedule(manager,student,date,choice,now,splitAmount('60.03','20','USD')))
  assert.match(render(transfer,'en','manager'),/Approve salary split/)
  assert.match(render(transfer,'ar','manager'),/اعتماد تقسيم الأجر/)
  assert.match(render(transfer,'ar','manager'),/40.03 USD/)
  assert.match(render(transfer,'en','manager'),/Cancel transfer/)
  assert.doesNotMatch(render(transfer,'en','coordinator'),/salary split|USD|Cancel transfer/i)
})
