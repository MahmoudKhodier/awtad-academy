import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import type { Lang, Role, ScreenProps } from '../core/types'

test('actual bilingual controls render at three widths, with scoped rows and accessible report actions', t => {
  const stamp = new Date('2026-12-28T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now:stamp})
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function mock(name:string,exports:unknown) {
    const id = require.resolve(name)
    const old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    t.after(() => {if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  let width = 320
  mock('react-native',{...require('react-native-web'),useWindowDimensions:() => ({width,height:720,scale:1,fontScale:1})})
  mock('lucide-react-native',new Proxy({}, {get:() => () => null}))
  const ui = require('../ui') as typeof import('../ui')
  const {StaffInsights} = require('./index') as typeof import('./index')
  const data = createSeed(stamp)
  data.entries.push({kind:'nomination',id:'nominee',staffId:'t1',studentId:'s1',authorId:'t1',
    createdAt:stamp.toISOString(),fields:{month:'2026-12',active:'1',message:'DO-NOT-SHARE'}})
  data.entries.push({kind:'workMinutes',id:'private',staffId:'m1',authorId:'m1',
    createdAt:stamp.toISOString(),fields:{date:'2026-12-25',minutes:'50',overtime:'5',summary:'MANAGER-ONLY'}})
  data.tickets.push({...data.tickets[0],studentId:'s3',kind:'pause',message:'OUTSIDE-BRANCH',status:'approved',
    handledAt:stamp.toISOString(),id:'pause'})
  function render(lang:Lang,id:string,role:Role='manager') {
    const actor = demoActor(role,data)
    if (role === 'coordinator') actor.branchScope=data.students[0].branch
    const props:ScreenProps = {lang,data,actor,t:(ar,en) => lang === 'ar' ? ar : en,route:{name:'work',sub:'insights',id},
      go(){},back(){},selectStudent(){},toast(){},student:undefined,busy:false,demo:true,save:async () => false}
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},React.createElement(StaffInsights,props)))
  }
  for (width of [320,390,1366]) for (const lang of ['ar','en'] as const) {
    const ar = lang === 'ar'
    for (const page of ['closing','minutes','movements','stops','recognition','usage']) {
      const html = render(lang,page)
      assert.match(html,/role="heading"/)
      assert.match(html,ar ? /التقارير الدورية/ : /Periodic reports/)
      assert.doesNotMatch(html,/DO-NOT-SHARE|@example.invalid|810201|NaN|\[object Object\]/)
      if (page === 'usage') {
        assert.match(html,ar ? /معاينة واتساب/ : /Preview WhatsApp/)
        assert.doesNotMatch(html,/Copy draft|نسخ المسودة|Welcome to Awtad|أهلًا بأسرة/)
      }
      if (page === 'minutes') assert.match(html,/MANAGER-ONLY/)
      if (page === 'stops') assert.match(html,/OUTSIDE-BRANCH/)
      if (page === 'movements') assert.match(html,ar ? /حركة الاشتراكات/ : /Subscription activity/)
      if (page === 'recognition') assert.match(html,ar ? /يونس طارق/ : /Younes Tarek/)
      const scoped = render(lang,page,'coordinator')
      assert.doesNotMatch(scoped,/MANAGER-ONLY|OUTSIDE-BRANCH|Family sign-ins|دخول الأسر|Preview WhatsApp/)
      if (page === 'usage') assert.match(scoped,ar ? /غير متاح/ : /unavailable/)
    }
    for (const role of ['visitor','teacher','parent'] as const)
      assert.match(render(lang,'closing',role),ar ? /غير متاح/ : /unavailable/)
  }
})
