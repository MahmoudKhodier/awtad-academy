import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { emptyAcademy, visitor } from '../core/seed'
import { dayLabel, plusDays, weekday } from '../core/time'
import type { Activity, Lang, Route } from '../core/types'
import { clearCatalogDrafts, currentDraft, draftKey, example, saveDraft } from './drafts'
import { demoOpenings, openingsFor, readOpenings, type OpeningsRequest, type PublicOpening } from './openingsClient'
import type { CatalogProps } from './shared'

test('only an anonymous bodyless call and the bounded four-field projection can populate the picker', async () => {
  const rows = demoOpenings()
  const calls:unknown[][] = []
  const run = openingsFor(async <T>(...args:unknown[]) => {
    calls.push(args)
    return {openings:rows} as T
  })
  assert.deepEqual(await run(),rows)
  assert.deepEqual(calls,[['openings']])
  const date = '2026-12-27', now = new Date('2026-12-26T22:00:00Z')
  const sample = {date,time:'18:30',weekday:0,duration:30}
  assert.deepEqual(readOpenings({openings:[{...sample,time:'00:00'},sample,sample]},now),[sample])
  for (const row of [null,0,{}, {...sample,staffId:'private'}, {...sample,duration:31}, {...sample,time:'2pm'},
    {...sample,time:'23:50'}, {...sample,weekday:1}, {...sample,date:plusDays(date,7)},
    {...sample,date:'2026-12-32'}, {...sample,time:'18:30\nprivate'}])
    assert.deepEqual(readOpenings({openings:[sample,row]},now),[])
  assert.deepEqual(readOpenings({openings:Array(7).fill(sample)},now),[])
  assert.deepEqual(readOpenings({openings:[sample],count:1},now),[])
  assert.deepEqual(readOpenings({openings:[{date:'2026-10-29',time:'23:30',duration:30,weekday:4}]},
    new Date('2026-10-29T10:00:00Z')),[])
})

// Exercise the real draft, schedule controls, review navigation and client seam
// using a synthetic React host. No browser, device, persistent storage or network.
test('online applications can pick or ignore suggestions in both languages', async suite => {
  const {createRoot} = require('react-dom/client') as {
    createRoot:(node:unknown) => {render:(tree:React.ReactNode)=>void;unmount:()=>void}
  }
  function substitute(name:string, exports:unknown) {
    const id = require.resolve(name), old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    suite.after(() => { if (old) require.cache[id]=old; else delete require.cache[id] })
  }
  type Control = {testID?:string;accessibilityLabel?:string;accessibilityState?:{selected?:boolean};
    children?:React.ReactNode;disabled?:boolean;onPress?:()=>unknown;onChangeText?:(s:string)=>void;value?:string}
  const controls = new Set<Control>()
  function Host(props:Control) {
    React.useLayoutEffect(() => {
      controls.add(props)
      return () => { controls.delete(props) }
    },[props])
    return null
  }
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    suite.after(() => { if (old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name) })
  }
  substitute('react-native',{View:({children}:React.PropsWithChildren) => children,Text:Host,TextInput:Host,Pressable:Host,
    Platform:{OS:'web'},useWindowDimensions:() => ({width:320,height:690,fontScale:1.3})})
  substitute('lucide-react-native',new Proxy({}, {get:() => () => null}))
  substitute('expo-clipboard',{})
  substitute('./Illustration',{Illustration:() => null})
  const {Language} = require('../ui') as typeof import('../ui')
  const {Apply} = require('./Apply') as typeof import('./Apply')
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  let route:Route|undefined, submitted = 0
  const suggestion = {...demoOpenings()[0],time:'19:30'}
  async function render(lang:Lang,demo:boolean,openings?:OpeningsRequest,activity:Activity='online') {
    const key = draftKey(visitor,demo,activity,'join')
    const original = {...example(activity,'first'),days:[(suggestion.weekday+1)%7],time:'16:00',agreed:true}
    const p:CatalogProps = {
      lang,demo,openings,route:{name:'register',activity,sub:'join:options:first'},actor:visitor,data:emptyAcademy(),
      t:(ar,en) => lang==='ar'?ar:en,busy:false,student:undefined,go:(name,params) => {route={name,...params}},
      selectStudent(){},back(){},toast(){},save:async()=>false,register:async()=>{submitted++;return 'ref'},
    }
    await React.act(async () => {
      root.render(null)
      clearCatalogDrafts()
    })
    route=undefined
    saveDraft(key,original)
    await React.act(async () => root.render(React.createElement(Language.Provider,{value:lang},React.createElement(Apply,{p,activity}))))
    return {original,draft:() => currentDraft(key)?.form}
  }
  const find = (label:string) => [...controls].find(c => c.accessibilityLabel===label || c.testID===label)
  const text = () => [...controls].map(c => c.children).filter(s => typeof s==='string').join('\n')
  const press = async (label:string) => {
    const control=find(label)
    assert.ok(control?.onPress && !control.disabled,label)
    await React.act(async () => { await control.onPress!() })
  }
  try {
    for (const lang of ['ar','en'] as const) {
      const ar=lang==='ar', label=dayLabel(suggestion.date,lang)+' · '+suggestion.time
      await suite.test(lang+' reads only after a tap and changes only preferences and consent',async () => {
        let calls=0
        const {original,draft}=await render(lang,false,async (...args) => {
          assert.deepEqual(args,[])
          calls++
          return [suggestion]
        })
        assert.equal(calls,0)
        await press('catalog-openings')
        assert.equal(calls,1)
        assert.match(text(),ar?/بتوقيت القاهرة · 30 دقيقة/:/Cairo time · 30 min/)
        assert.deepEqual(draft(),original)
        await press(label)
        await press(label)
        assert.equal(find(label)?.accessibilityState?.selected,true)
        assert.deepEqual(draft(),{...original,days:[...original.days,weekday(suggestion.date)],time:'19:30',agreed:false})
        assert.equal(route,undefined)
        assert.equal(submitted,0)
        await press('catalog-next')
        assert.deepEqual(route,{name:'register',activity:'online',sub:'join:review:first'})
        assert.equal(submitted,0)
      })
      await suite.test(lang+' works offline, preserves typed changes, and hides suggestions outside online preferences',async () => {
        let calls=0
        const source = async () => {
          if (!calls++) throw new Error('synthetic offline error')
          return []
        }
        const {original,draft}=await render(lang,false,source)
        await press('catalog-openings')
        assert.match(text(),ar?/تعذّر عرض المواعيد/:/Couldn’t load times/)
        assert.doesNotMatch(text(),/synthetic offline error/)
        const input = [...controls].find(c => c.value===original.time)
        assert.ok(input?.onChangeText)
        await React.act(async () => input.onChangeText!('12:45'))
        await press('catalog-openings')
        assert.match(text(),ar?/لا توجد اقتراحات/:/No suggestions/)
        assert.deepEqual(draft(),{...original,time:'12:45',agreed:false})
        await press(ar?'أريد مواعيد أخرى من الإدارة':'Ask the office for other times')
        assert.equal(find('catalog-openings'),undefined)
        await render(lang,false,source,'onsite')
        assert.equal(find('catalog-openings'),undefined)
        await render(lang,false)
        assert.equal(find('catalog-openings'),undefined)
        await render(lang,true,source)
        await press('catalog-openings')
        assert.match(text(),ar?/أمثلة للتجربة/:/Demo times/)
        assert.equal(calls,2)
        assert.equal(submitted,0)
      })
    }
    await suite.test('ignores a delayed result after switching to office scheduling',async () => {
      let finish!:(rows:PublicOpening[])=>void
      const pending = new Promise<PublicOpening[]>(resolve => {finish=resolve})
      const {draft,original}=await render('en',false,() => pending)
      await press('catalog-openings')
      assert.equal(find('catalog-openings')?.disabled,true)
      await press('Ask the office for other times')
      await React.act(async () => finish([suggestion]))
      assert.equal(find(dayLabel(suggestion.date,'en')+' · '+suggestion.time),undefined)
      assert.deepEqual(draft(),{...original,schedule:'ask',agreed:false})
    })
  } finally {
    await React.act(async () => root.unmount())
    clearCatalogDrafts()
  }
})
