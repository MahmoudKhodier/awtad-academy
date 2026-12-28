import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {emptyAcademy} from '../core/seed'
import type {Actor, Lang, Route, ScreenProps, Student} from '../core/types'
import type {Session} from '../core/session'

// Keep React state, effects and real shared controls. Stub only platform views
// and unrelated settings dependencies, without a browser or a running app.
test('search interaction and scope changes',async suite=>{
  const {createRoot}=require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(child:React.ReactNode)=>void;unmount:()=>void}
  }
  const undo:Array<()=>void>=[]
  let focus='',commits=0
  const globals=globalThis as Record<string,unknown>
  for(const [key,value] of Object.entries({
    IS_REACT_ACT_ENVIRONMENT:true,window:{HTMLIFrameElement:class{}},
    document:{querySelector:(selector:string)=>({focus(){focus=selector},scrollIntoView(){}})},
    requestAnimationFrame:(run:()=>void)=>{run();return 1},cancelAnimationFrame(){},
  })){
    const previous=Object.getOwnPropertyDescriptor(globals,key)
    Object.defineProperty(globals,key,{value,configurable:true})
    undo.push(()=>{if(previous)Object.defineProperty(globals,key,previous);else delete globals[key]})
  }
  function replace(name:string,exports:unknown){
    const id=require.resolve(name),previous=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    undo.push(()=>{if(previous)require.cache[id]=previous;else delete require.cache[id]})
  }
  type Control={
    testID?:string;accessibilityLabel?:string;accessibilityState?:{selected?:boolean}
    children?:React.ReactNode;onPress?:()=>void;value?:string;autoFocus?:boolean
    onKeyPress?:(event:{nativeEvent:{key:string};preventDefault:()=>void})=>void
    onSubmitEditing?:()=>void;onChangeText?:(text:string)=>void
    ref?:React.Ref<{focus:()=>void}>
  }
  const controls=new Set<Control>()
  function Primitive(props:Control){
    React.useImperativeHandle(props.ref,()=>({focus(){focus='input'}}))
    React.useLayoutEffect(()=>{
      controls.add(props)
      if(props.testID?.startsWith('hit-'))commits++
      return ()=>{controls.delete(props)}
    },[props])
    return props.children??null
  }
  const icon=()=>null
  replace('react-native',{Text:icon,TextInput:Primitive,Pressable:Primitive,View:Primitive,
    Platform:{OS:'web'},useWindowDimensions:()=>({width:1280,height:800,fontScale:1})})
  replace('lucide-react-native',new Proxy({},{get:()=>icon}))
  replace('../updates',{})
  replace('../push',{})
  replace('../catalog/Illustration',{Illustration:icon})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{try{await React.act(async()=>root.unmount())}finally{undo.reverse().forEach(fn=>fn())}})
  const {Services}=require('./Services') as typeof import('./Services')
  const {Language}=require('../ui') as typeof import('../ui')
  const students:Student[]=Array.from({length:19},(_,i)=>({
    id:'pupil-'+i,name:'هبة أحمد',nameEn:'Heba Ahmed',code:'X-'+(100+i),teacherId:i===18?'other':'t',
    branch:i===0?'west':'east',activity:'online',level:'1',email:'test@invalid.test',
  }))
  const teacher:Actor={role:'teacher',name:'Teacher',id:'t',studentIds:students.map(s=>s.id)}
  const office:Actor={...teacher,id:'c',role:'coordinator'}
  const data={...emptyAcademy(),students,people:[{id:'c',name:'موظف',nameEn:'Staff',role:'coordinator' as const,active:true}]}
  const visits:Route[]=[]
  const go:ScreenProps['go']=(name,params)=>{visits.push({name,...params})}
  const leave=()=>React.act(async()=>root.render(null))
  async function show(route:Route,actor:Actor,lang:Lang='en',snapshot=data,viewVersion=1){
    const props:ScreenProps={actor,route,lang,t:(a,b)=>lang==='ar'?a:b,data:snapshot,go:(...args)=>go(...args),demo:true,student:undefined,
      busy:false,back(){},selectStudent(){},toast(){},save:async()=>assert.fail('Search must never write records')}
    await React.act(async()=>root.render(React.createElement(Language.Provider,{value:lang},
      React.createElement(Services,{...props,session:{viewVersion} as Session,signOut(){}}))))
  }
  const byId=(id:string)=>[...controls].find(c=>c.testID===id)
  const hit=(i:number)=>byId('hit-'+i)
  const field=()=>[...controls].find(c=>c.onChangeText)!
  const type=(text:string)=>React.act(async()=>field().onChangeText!(text))
  const enter=()=>React.act(async()=>field().onSubmitEditing!())
  async function arrow(key:string){
    let prevented=false
    await React.act(async()=>field().onKeyPress!({nativeEvent:{key},preventDefault(){prevented=true}}))
    assert.equal(prevented,true)
  }

  await suite.test('arrows only update changed rows, Enter and Back retain the selected profile and page',async()=>{
    const route:Route={name:'search'}
    await show(route,teacher)
    assert.ok(byId('service-roster'))
    assert.equal(field().autoFocus,true)
    await type('هِبة أحمد')
    assert.ok(hit(14))
    assert.equal(hit(15),undefined)
    await enter()
    assert.equal(visits.length,0)
    commits=0
    await type('Heba')
    await type('هِبة أحمد')
    assert.equal(commits,0,'the visible student rows have not changed')
    await arrow('ArrowDown')
    assert.equal(commits,1)
    await arrow('ArrowDown')
    assert.equal(commits,3)
    assert.equal(hit(1)?.accessibilityState?.selected,true)
    await show(route,teacher)
    assert.equal(commits,3)
    await React.act(async()=>[...controls].find(c=>c.accessibilityLabel==='More results · 3')!.onPress!())
    assert.equal(commits,6,'only three new results mount')
    await React.act(async()=>hit(16)!.onPress!())
    assert.deepEqual(visits.pop(),{name:'student',id:'pupil-16'})
    await leave()
    await show(route,teacher)
    assert.equal(field().value,'هِبة أحمد')
    assert.equal(focus,'[data-testid=hit-16]')
    assert.equal(hit(16)?.accessibilityState?.selected,true)
    await arrow('ArrowUp')
    await enter()
    assert.deepEqual(visits.pop(),{name:'student',id:'pupil-15'})
    await leave()
    await show(route,{...teacher,studentIds:['pupil-0']})
    assert.equal(field().autoFocus,true)
    assert.equal(hit(1),undefined)
    await enter()
    assert.equal(visits.length,0,'a missing selection must not open another namesake')
    await arrow('ArrowDown')
    await enter()
    assert.equal(visits.pop()?.id,'pupil-0')
    await leave()
    await show(route,teacher,'en',data,2)
    assert.equal(field().value,'')
    await leave()
  })

  await suite.test('no stale matches across language, assignment, roster or branch changes',async()=>{
    const route:Route={name:'search'}
    await show(route,teacher)
    await type('X-۱۱۸')
    assert.equal(hit(0),undefined)
    await type('X-١٠٠')
    assert.match(hit(0)!.accessibilityLabel!,/Heba Ahmed/)
    await show(route,teacher,'ar')
    assert.match(hit(0)!.accessibilityLabel!,/هبة أحمد/)
    const previousPress=hit(0)!.onPress!
    await show(route,teacher,'ar',{...data,students:[{...students[0],teacherId:'other'}]})
    assert.equal(hit(0),undefined)
    await React.act(async()=>previousPress())
    assert.equal(visits.length,0,'a delayed press after reassignment cannot open the previous profile')
    await show(route,{...teacher,studentIds:[]})
    assert.equal(hit(0),undefined)
    await leave()
    await show(route,{...office,branchScope:'east'})
    assert.equal(field().value,'')
    await type('X-100')
    assert.equal(hit(0),undefined)
    await show(route,{...office,branchScope:'west'})
    assert.match(hit(0)!.accessibilityLabel!,/X-100/)
    await React.act(async()=>byId('clear-search')!.onPress!())
    assert.equal(focus,'input')
    assert.ok(byId('service-schedule-open'))
    await leave()
  })

  await suite.test('home labels in either language lead to the correct office routes and retain role boundaries',async()=>{
    for(const lang of ['ar','en'] as const){
      await show({name:'search'},office,lang)
      for(const [query,name,sub] of [
        ['ملفات الطلاب','roster'],['Student records','roster'],['Registrations','enrollments'],
        ['جدول الحصص','schedule'],['Open times','schedule','open'],['البحث عن موعد شاغر','schedule','open'],
        ['Find openings','schedule','open'],['المواعيد الشاغرة','schedule','open'],['All services','tools'],
      ] as const){
        await type(query)
        await enter()
        const target=visits.pop()
        assert.equal(target?.name,name,query)
        assert.equal(target?.sub,sub,query)
      }
      await leave()
    }
    await show({name:'search'},{...teacher,role:'parent'})
    await type('مواعيد')
    await arrow('ArrowDown')
    await arrow('ArrowDown')
    await enter()
    assert.equal(visits.pop()?.name,'availability')
    await type('X-100')
    assert.equal(hit(0),undefined)
    await leave()
  })

  await suite.test('program accessible names use the same words and separators as their visible content',async()=>{
    await show({name:'search'},{...teacher,role:'visitor'})
    await type('Quran')
    assert.equal(hit(0)?.accessibilityLabel,'Quran online Program')
    assert.equal(hit(1)?.accessibilityLabel,'Quran at the academy Program')
    await leave()
  })

  await suite.test('game names open distinct activities in either language without duplicating the shortcut',async()=>{
    const games=[
      ['match','بطاقات الذاكرة','Memory match'],['missing','الكلمة المخفية','Missing word'],
      ['order','رتّب الآيات','Put ayahs in order'],['next','ما الآية التالية؟','What comes next?'],
      ['listen','استمع وأكمل','Listen and continue'],
    ] as const
    for(const role of ['parent','teacher'] as const)for(const lang of ['ar','en'] as const){
      const route:Route={name:'search'},actor={...teacher,role}
      await show(route,actor,lang)
      assert.equal([...controls].filter(c=>c.testID==='service-learning-games').length,role==='parent'?1:0)
      for(const [game,ar,en] of games){
        assert.equal([...controls].some(c=>c.accessibilityLabel===ar||c.accessibilityLabel===en),false)
        await type(lang==='en'?ar:en)
        assert.equal(hit(0)?.accessibilityLabel,lang==='en'?en:ar)
        await enter()
        assert.deepEqual(visits.pop(),{name:'learning',sub:'games',game})
        await type('')
      }
      await type('memory')
      await arrow('ArrowDown')
      await arrow('ArrowDown')
      await enter()
      assert.deepEqual(visits.pop(),{name:'learning',sub:'games',game:'match'})
      await leave()
      await show(route,actor,lang)
      assert.equal(focus,'[data-testid=hit-1]')
      await type('الألعاب')
      await enter()
      assert.deepEqual(visits.pop(),{name:'learning',sub:'games'})
      await leave()
    }
    for(const role of ['visitor','coordinator','manager'] as const){
      await show({name:'search'},{...office,role})
      await type('بطاقات الذاكرة')
      assert.equal(hit(0),undefined)
      await leave()
    }
  })
})
