import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { emptyAcademy, visitor } from '../core/seed'
import type { Activity, Lang, Registration, Route, T } from '../core/types'
import { accents } from '../ui/palette'
import { activityActions } from './palette'
import { branchName, intents, type Intent } from './content'
import { stageTitle } from './application'
import { clearCatalogDrafts, currentDraft, draftKey, example, latestReference, saveDraft } from './drafts'
import { campDestination } from './publicConfig'
import { destinations } from './destinations'
import type { CatalogProps } from './shared'

// Mount the real screens and UI controls, with an in-memory host and synthetic clipboard.
test('public application choices and confirmation', async suite => {
  const {createRoot} = require('react-dom/client') as {
    createRoot: (container:unknown) => {render:(node:React.ReactNode)=>void; unmount:()=>void}
  }
  function substitute(name:string, exports:unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id, filename:id, loaded:true, exports} as NodeModule
    suite.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  type Control = {
    testID?:string
    children?: React.ReactNode; selectable?:boolean; accessibilityLiveRegion?:string
    accessibilityLabel?:string; accessibilityRole?:string; accessibilityState?:{selected?:boolean; checked?:boolean}
    onPress?:()=>unknown; onSubmitEditing?:()=>unknown; disabled?:boolean
    value?:string; onChangeText?:(text:string)=>void; style?:unknown; inputMode?:string
  }
  const controls = new Set<Control>()
  function Host(props:Control) {
    React.useLayoutEffect(() => {
      controls.add(props)
      return () => { controls.delete(props) }
    }, [props])
    return null
  }
  const platform = {OS:'web'}
  const viewport = {width:320,height:650,fontScale:1}
  const writes:string[] = [], announcements:string[] = []
  const launches:string[][] = []
  let configured = '', submitted = 0
  let allowed = true
  const clipboard = {writeText: async (value:string) => {
    if (!allowed) throw new Error('Denied')
    writes.push(value)
  }}
  const navigator = {clipboard: clipboard as typeof clipboard | undefined}
  const globals = globalThis as Record<string,unknown>
  const fakeWindow = {HTMLIFrameElement:class {}, open:(...args:string[]) => launches.push(args)}
  for (const [name,value] of Object.entries({navigator, window:fakeWindow, IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globals, name)
    Object.defineProperty(globals, name, {configurable:true, value})
    suite.after(() => { if (old) Object.defineProperty(globals,name,old); else delete globals[name] })
  }
  substitute('react-native', {
    Platform:platform, View:({children}:React.PropsWithChildren) => children, Text:Host, TextInput:Host, Pressable:Host,
    Linking:{openURL:async (url:string) => launches.push([url])},
    useWindowDimensions:() => viewport,
    AccessibilityInfo:{announceForAccessibility:(text:string) => announcements.push(text)},
  })
  substitute('expo-clipboard', {setStringAsync:async (value:string) => {
    if (allowed) writes.push(value)
    return allowed
  }})
  substitute('lucide-react-native', new Proxy({}, {get:() => () => null}))
  substitute('./Illustration', {Illustration:() => null})
  substitute('./publicConfig', {campDestination:(demo:boolean) => campDestination(demo,configured)})
  const {Language} = require('../ui') as typeof import('../ui')
  const {CatalogScreen} = require('./index') as typeof import('./index')
  const root = createRoot({nodeType:1, tagName:'DIV', addEventListener(){}, ownerDocument:{nodeType:9,addEventListener(){}}})
  const reference = 'application-Returned-12-AbC098'
  let next:Route, generated:string
  async function render(route:Route, lang:Lang, demo = true, overrides:Partial<Pick<CatalogProps,'register'|'routeCurrent'>> = {}) {
    const props:CatalogProps = {
      route,lang,demo,actor:visitor,data:emptyAcademy(),busy:false,student:undefined,
      t:(ar,en) => lang === 'ar' ? ar : en, go:(name,params) => { next = {name,...params} },
      selectStudent(){},back(){},toast(){},save:async () => false,
      register:async request => { submitted++; generated = request.id; return reference },
      ...overrides,
    }
    await React.act(async () => root.render(React.createElement(Language.Provider, {value:lang}, React.createElement(CatalogScreen,props))))
  }
  const buttons = (label:string) => [...controls].filter(c => c.accessibilityRole === 'button' && c.accessibilityLabel === label)
  const style = (c:Control) => {
    const values = typeof c.style === 'function' ? c.style({pressed:false}) : c.style
    return Object.assign({}, ...[values].flat(Infinity))
  }
  const control = (id:string) => {
    const match = [...controls].find(c => c.testID === id)
    assert.ok(match,id)
    return match
  }
  const field = (label:string) => {
    const input = [...controls].find(c => c.onChangeText && c.accessibilityLabel === label)
    assert.ok(input?.onChangeText,label)
    return input
  }
  const text = () => [...controls].map(c => c.children).filter(s => typeof s === 'string').join('\n')
  const feedback = () => [...controls].find(c => c.accessibilityLiveRegion === 'polite')?.children
  async function press(label:string) {
    const matches = buttons(label)
    assert.equal(matches.length, 1, label)
    const button = matches[0]
    assert.ok(button.onPress && !button.disabled)
    await React.act(async () => { await button.onPress!() })
  }
  try {
    await suite.test('Previous and Edit reuse application history, including when resumed mid-form', async t => {
      let journey!: ReturnType<typeof import('../core/navigation').useJourney>
      let pop!: (event:{state:unknown})=>void
      const entries: unknown[] = []
      let position = 0
      const history = {
        get state() { return entries[position] },
        replaceState(state:unknown) { entries[position]=state },
        pushState(state:unknown) { entries[++position]=state; entries.length=position+1 },
        go(offset:number) { position+=offset; pop({state:this.state}) },
        back() { this.go(-1) },
      }
      const host = {...fakeWindow, location:{hash:'#home'}, history,
        addEventListener(name:string,handler:typeof pop) { if(name==='popstate') pop=handler },
        removeEventListener(){},
      }
      for (const [key,value] of Object.entries({window:host,document:{addEventListener(){},removeEventListener(){}}})) {
        const old=Object.getOwnPropertyDescriptor(globals,key)
        Object.defineProperty(globals,key,{configurable:true,value})
        t.after(()=>{ if(old) Object.defineProperty(globals,key,old); else delete globals[key] })
      }
      const {useJourney} = require('../core/navigation') as typeof import('../core/navigation')
      function Screen() { journey=useJourney('visitor'); return null }
      const step = (stage:string,branch='first') => React.act(async () => {
        journey.go('register',{activity:'onsite',sub:'join:'+stage+':'+branch})
      })
      const back = () => React.act(async () => { journey.back() })
      await React.act(async () => root.render(React.createElement(Screen)))
      try {
        await step('student')
        await step('options')
        await step('review','fifth')
        await step('options','fifth')
        assert.equal(position,2)
        assert.equal(journey.route.sub,'join:options:fifth')
        await step('student','fifth')
        await back()
        assert.equal(journey.route.name,'home')
        await step('review')
        await step('options')
        await step('student')
        assert.equal(position,1)
        await back()
        assert.equal(journey.route.name,'home')
        await step('options')
        await step('review')
        await step('student')
        await back()
        assert.equal(journey.route.name,'home')
      } finally {
        await React.act(async () => root.render(null))
      }
    })
    for (const lang of ['ar','en'] as const) {
      const ar = lang === 'ar'
      const translate:T = (a,e) => ar?a:e
      await suite.test(lang + ' narrow phones can review and confirm every programme and request type', async t => {
        t.after(() => {viewport.width=320;viewport.fontScale=1})
        const options:Partial<Record<Intent,string>> = {
          join:translate('انضمام','Enrolment'), private:translate('حلقة فردية','Private'),
          placement:translate('تحديد مستوى','Placement'), group:translate('مجموعة','Group'),
        }
        let checked = 0
        for (const activity of Object.keys(intents) as Activity[]) for (const intent of intents[activity]) {
          await React.act(async () => { root.render(null);clearCatalogDrafts() })
          viewport.width=checked%2?390:320
          viewport.fontScale=1.35
          await render({name:'program',activity},lang)
          if (intent !== intents[activity][0]) {
            await press(activity==='online' ? translate('استفسار عن مجموعة','Ask about a group') : options[intent]!)
          }
          const branch = activity==='onsite'?'fifth':'first'
          if (activity==='onsite') await press(branchName(translate,branch))
          await press(control('catalog-start').accessibilityLabel!)
          assert.deepEqual(next,{name:'register',activity,sub:[intent,'student',branch].join(':')})
          await render(next,lang)
          assert.ok(text().includes(stageTitle(translate,'student')))
          await press(translate('املأ ببيانات تجريبية','Use sample details'))
          const sample = example(activity,branch)
          await press(translate('اختيار تفاصيل الطلب','Choose request details'))
          await render(next,lang)
          assert.ok(text().includes(stageTitle(translate,'options')))
          if (activity==='online' || activity==='onsite' || intent==='trial') {
            const ask = buttons(translate('أريد مواعيد أخرى من الإدارة','Ask the office for other times'))[0]
            assert.equal(style(ask).flexBasis,'100%')
            assert.equal(style(buttons(translate('السبت','Saturday'))[0]).flexBasis,'100%')
            assert.equal(field(translate('الوقت المفضّل بتوقيت القاهرة (24 ساعة)','Preferred time in Cairo (24-hour clock)')).inputMode,'numeric')
          }
          const note = ar?'سؤال تجريبي عن demo@example.test':'Sample question about demo@example.test'
          await React.act(async () => field(translate('ملاحظات أو أسئلة (اختياري)','Notes or questions (optional)')).onChangeText!(note))
          await press(translate('راجع الطلب','Review request'))
          const review = next, sent:Registration[] = []
          const register = async (data:Registration) => { sent.push(data);return reference }
          await render(review,lang,true,{register})
          assert.ok(text().includes(stageTitle(translate,'review')))
          assert.equal(style(control('catalog-next')).backgroundColor,accents[activityActions[activity]].solid)
          const details = [...controls].filter(c => c.selectable)
          assert.equal(style(details.find(c => c.children===sample.phone)!).writingDirection,'ltr')
          assert.equal(style(details.find(c => c.children===note)!).writingDirection,ar?'rtl':'ltr')
          await press(translate('الخصوصية','Privacy'))
          await render(next,lang)
          await render(review,lang,true,{register})
          const save = translate('احفظ على هذا الجهاز','Save on this device')
          await press(save)
          assert.equal(sent.length,0)
          const consent = [...controls].find(c => c.accessibilityRole==='checkbox')!
          await React.act(async () => { consent.onPress!() })
          await press(save)
          assert.equal(sent.length,1)
          assert.equal(sent[0].name,sample.name)
          assert.equal(sent[0].notes,note)
          if (activity==='onsite') assert.equal(sent[0].branch,branchName(ar => ar,'fifth')) // one stored name in either language
          assert.deepEqual(next,{name:'registered',activity,id:reference})
          checked++
        }
        assert.equal(checked,11)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' keeps batched edits and validates the latest input on the keyboard action', async () => {
        await React.act(async () => clearCatalogDrafts())
        const key = draftKey(visitor,false,'online','join')
        const form = example('online','first')
        const start = {name:'register',activity:'online',sub:'join:student:first'} as const
        await render(start,lang,false)
        const edits = [
          [ar?'اسم الطالب الثلاثي':'Student’s three-part name', form.name],
          [ar?'تاريخ الميلاد':'Date of birth', form.birth],
          [ar?'اسم ولي الأمر':'Guardian name', form.guardian],
          [ar?'واتساب مع كود البلد':'WhatsApp with country code', form.phone],
          [ar?'البريد الإلكتروني (اختياري)':'Email (optional)', form.email],
          [ar?'محل الإقامة (المدينة والبلد)':'Residence (city and country)', form.residence],
        ]
        const last = field(edits.at(-1)![0])
        next = start
        await React.act(async () => {
          for (const [label,value] of edits) field(label).onChangeText!(value)
          await last.onSubmitEditing!()
        })
        for (const [label,value] of edits) assert.equal(field(label).value,value,label)
        assert.deepEqual(next,{...start,sub:'join:options:first'})
        await render(next,lang,false)
        const days = [ar?'السبت':'Saturday',ar?'الأحد':'Sunday']
        await React.act(async () => {
          for (const day of days) buttons(day)[0].onPress!()
        })
        assert.deepEqual(currentDraft(key)?.form.days,[6,0])
        await press(ar?'الخطوة السابقة':'Previous step')
        await render(next,lang,false)
        for (const [label,value] of edits) assert.equal(field(label).value,value,label)
        const input = field(edits.at(-1)![0])
        await React.act(async () => { input.onChangeText!(''); await input.onSubmitEditing!() })
        assert.deepEqual(next,start)
        assert.match(text(),ar?/اكتب المدينة والبلد/:/Enter a city and country/)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' stale sample, discard and confirmation taps cannot replace newer work', async () => {
        await React.act(async () => clearCatalogDrafts())
        const key = draftKey(visitor,true,'football','trial')
        const start = {name:'register',activity:'football',sub:'trial:student:first'} as const
        await render(start,lang)
        const sample = buttons(translate('املأ ببيانات تجريبية','Use sample details'))[0].onPress!
        const name = translate('اسم اللاعب','Player name')
        await React.act(async () => { field(name).onChangeText!('First Example'); sample() })
        assert.equal(field(name).value,'First Example')
        await press(translate('حذف المسودة','Discard draft'))
        assert.equal(control('catalog-next').disabled,true)
        const discard = buttons(translate('احذف المسودة','Discard draft'))[0].onPress!
        await React.act(async () => { field(name).onChangeText!('Second Example'); discard() })
        assert.equal(field(name).value,'Second Example')
        assert.equal(control('catalog-next').disabled,false)
        const form = example('football','first')
        await React.act(async () => saveDraft(key,form))
        await render({...start,sub:'trial:review:first'},lang)
        const consent = [...controls].find(c => c.accessibilityRole === 'checkbox')!
        await React.act(async () => { saveDraft(key,{...form,notes:'New question'}); consent.onPress!() })
        assert.equal(currentDraft(key)?.form.agreed,false)
        assert.ok(text().includes('New question'))
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' completing a save during Back keeps the receipt without hijacking navigation', async () => {
        await React.act(async () => clearCatalogDrafts())
        const key = draftKey(visitor,false,'football','trial')
        const route = {name:'register',activity:'football',sub:'trial:review:first'} as const
        const save = ar?'أرسل الطلب للإدارة':'Send request to the office'
        let current = true, calls = 0, finish!:(value:string)=>void
        const pending = new Promise<string>(resolve=>{finish=resolve})
        await React.act(async () => saveDraft(key,{...example('football','first'),agreed:true}))
        await render(route,lang,false,{register:async () => {calls++;return pending},routeCurrent:() => current})
        const send = buttons(save)[0].onPress!
        let saving!:unknown
        next = {name:'home'}
        await React.act(async () => { saving = send(); send() })
        assert.equal(calls,1)
        assert.equal(buttons(ar?'تعديل بيانات الطالب':'Edit student details')[0].disabled,true)
        current = false
        await React.act(async () => { finish(reference); await saving })
        assert.deepEqual(next,{name:'home'})
        assert.equal(latestReference(key),reference)
        assert.equal(currentDraft(key),undefined)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' programme waits for an in-flight save and resumes the same review on failure', async () => {
        await React.act(async () => clearCatalogDrafts())
        const key = draftKey(visitor,false,'football','trial')
        const review = {name:'register',activity:'football',sub:'trial:review:first'} as const
        const form = {...example('football','first'),agreed:true}
        let finish!:()=>void
        const pending = new Promise<undefined>(resolve=>{finish=()=>resolve(undefined)})
        await React.act(async () => saveDraft(key,form))
        await render(review,lang,false,{register:()=>pending})
        let saving:unknown
        await React.act(async () => { saving=control('catalog-next').onPress!() })
        await render({name:'program',activity:'football'},lang,false)
        assert.equal(control('catalog-start').disabled,true)
        assert.equal(control('catalog-start').accessibilityLabel,translate('جارٍ حفظ الطلب…','Saving request…'))
        await React.act(async () => { finish();await saving })
        assert.ok(text().includes(stageTitle(translate,'review')))
        await press(translate('أكمل المسودة','Resume draft'))
        assert.deepEqual(next,review)
        await render(next,lang,false)
        assert.ok(text().includes(form.name))
        assert.equal(control('catalog-next').accessibilityLabel,translate('أعد إرسال الطلب نفسه','Retry the same request'))
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' retries an identical request after formatting, navigation and a language change', async () => {
        await React.act(async () => clearCatalogDrafts())
        const key = draftKey(visitor,false,'football','trial')
        const review = {name:'register',activity:'football',sub:'trial:review:first'} as const
        const attempts:Registration[] = []
        const register = async (request:Registration) => {
          attempts.push(request)
          if (attempts.length === 1) throw new Error('Response lost')
          return reference
        }
        await React.act(async () => saveDraft(key,{...example('football','first'),notes:'Sample question',agreed:true}))
        await render(review,ar?'en':'ar',false,{register})
        await press(ar?'Send request to the office':'أرسل الطلب للإدارة')
        assert.equal(attempts.length,1)
        await render(review,lang,false,{register})
        assert.match(text(),ar?/تعذّر تأكيد استلام الطلب/:/Couldn’t confirm receipt/)
        await press(ar?'تعديل تفاصيل الطلب':'Edit request details')
        await render(next,lang,false,{register})
        const notes = translate('ملاحظات أو أسئلة (اختياري)','Notes or questions (optional)')
        await React.act(async () => field(notes).onChangeText!('A different question'))
        await press(translate('راجع الطلب','Review request'))
        await render(next,lang,false,{register})
        assert.match(text(),ar?/يبدأ طلبًا جديدًا/:/starts a new request/)
        assert.equal(buttons(translate('أعد إرسال الطلب نفسه','Retry the same request')).length,0)
        await press(translate('تواصل مع الإدارة','Contact the office'))
        assert.deepEqual(next,{name:'contact'})
        await render(next,lang,false,{register})
        await render(review,lang,false,{register})
        assert.ok(text().includes('A different question'))
        await press(translate('تعديل تفاصيل الطلب','Edit request details'))
        await render(next,lang,false,{register})
        await React.act(async () => {
          field(ar?'الوقت المفضّل بتوقيت القاهرة (24 ساعة)':'Preferred time in Cairo (24-hour clock)').onChangeText!('١٧٣٠')
          field(notes).onChangeText!(' Sample question ')
        })
        await press(ar?'راجع الطلب':'Review request')
        await render(next,lang,false,{register})
        const confirm = [...controls].find(c => c.accessibilityRole === 'checkbox')!
        assert.equal(confirm.accessibilityState?.checked,false)
        assert.doesNotMatch(text(),/Terms reviewed|مراجعة الشروط/)
        await React.act(async () => { confirm.onPress!() })
        assert.ok(text().includes(attempts[0].preferredDays[0]))
        await press(ar?'أعد إرسال الطلب نفسه':'Retry the same request')
        assert.deepEqual(attempts,[attempts[0],attempts[0]])
        assert.deepEqual(next,{name:'registered',activity:'football',id:reference})
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' shows one academy email address and previews the chosen enquiry before launch', async () => {
        const directory = destinations((a,e) => ar ? a : e)
        const general = ar ? 'استفسار عام' : 'General enquiry'
        for (const sub of ['email','refundEmail','privacyEmail'] as const) {
          await render({name:'contact'},lang)
          assert.ok(text().includes(directory.email.title))
          assert.equal(text().split(directory.email.recipient).length - 1,1)
          const topic = directory[sub]
          await press(sub === 'email' ? general : topic.title)
          assert.deepEqual(next,{name:'contact',sub})
          await render(next,lang)
          assert.ok(text().includes(topic.recipient) && topic.text && text().includes(topic.text))
          assert.equal(buttons(ar ? 'فتح مسودة البريد' : 'Open email draft').length,1)
          assert.equal(launches.length,0)
        }
      })
      await suite.test(lang + ' shows an online group enquiry before selection and resumes its own draft', async () => {
        const group = ar ? 'مجموعة' : 'Group'
        const enquiry = ar ? 'استفسار عن مجموعة' : 'Ask about a group'
        await render({name:'program',activity:'onsite'},lang)
        assert.equal(buttons(group).length,1)
        await render({name:'program',activity:'online'},lang)
        const order = [...controls].map(c => c.accessibilityLabel)
        const start = order.indexOf(ar ? 'جرّب طلب الانضمام' : 'Try an application')
        const ask = order.indexOf(ar ? 'استفسر عن الرسوم والمواعيد' : 'Ask about fees and times')
        assert.ok(ask >= 0 && ask < start, 'Place the eligibility enquiry before applying')
        assert.equal(buttons(group).length,0)
        assert.equal(buttons(enquiry)[0].accessibilityState?.selected,false)
        await press(enquiry)
        assert.equal(buttons(enquiry)[0].accessibilityState?.selected,true)
        assert.match(text(),ar ? /المعلن حلقات فردية/ : /published format is one to one/)
        assert.equal(buttons(ar ? 'ابدأ الاستفسار' : 'Start group enquiry').length,0)
        await press(ar ? 'تجربة · ابدأ الاستفسار' : 'Demo · Start group enquiry')
        const groupStart = {name:'register',activity:'online',sub:'group:student:first'}
        assert.deepEqual(next,groupStart)
        await React.act(async () => saveDraft(draftKey(visitor,true,'online','group'),example('online','first')))
        await press(ar ? 'أكمل المسودة' : 'Resume draft')
        assert.deepEqual(next,groupStart)
      })
      await suite.test(lang + ' only copies the returned reference, with visible feedback and manual recovery', async () => {
        const copy = ar ? 'نسخ المرجع' : 'Copy reference'
        const success = ar ? 'تم نسخ المرجع.' : 'Reference copied.'
        const fallback = ar ? /حدّد المرجع وانسخه يدويًا/ : /Select the reference and copy it manually/
        saveDraft(draftKey(visitor,true,'football','trial'),{...example('football','first'),agreed:true})
        await render({name:'register',activity:'football',sub:'trial:review:first'},lang)
        await press(ar ? 'احفظ على هذا الجهاز' : 'Save on this device')
        assert.notEqual(generated,reference)
        assert.deepEqual(next,{name:'registered',activity:'football',id:reference})
        await render(next,lang)
        assert.match(text(),ar ? /لم يُرسل طلب أو تُحجز حصة أو يُدفع مبلغ/ : /No request was sent, place booked or payment made/)
        assert.equal(writes.length,0)
        assert.equal(feedback(),'')
        await press(copy)
        assert.deepEqual(writes,[reference])
        assert.equal(feedback(),success)
        allowed = false
        await press(copy)
        assert.match(String(feedback()),fallback)
        assert.ok([...controls].some(c => c.selectable && c.children === reference))
        navigator.clipboard = undefined
        await press(copy)
        assert.match(String(feedback()),fallback)
        navigator.clipboard = clipboard
        allowed = true
        await press(copy)
        assert.equal(feedback(),success)
        assert.deepEqual(writes,[reference,reference])
        const other = 'application-other-75'
        const receipt = next
        await press(ar ? 'اختيار حساب تجريبي' : 'Choose a demo account')
        assert.deepEqual(next,{name:'login'})
        await render({...receipt,id:other},lang,false)
        assert.equal(buttons(ar ? 'اختيار حساب تجريبي' : 'Choose a demo account').length,0)
        assert.equal(buttons(copy).length,0)
        assert.ok(!text().includes(other) && !text().includes(reference))
        assert.doesNotMatch(text(), ar ? /استلمنا طلبك/ : /Request received/)
        await React.act(async () => saveDraft(draftKey(visitor,false,'football','trial'),{...example('football','first'),agreed:true}))
        await render({name:'register',activity:'football',sub:'trial:review:first'},lang,false)
        await press(ar ? 'أرسل الطلب للإدارة' : 'Send request to the office')
        await render(next,lang,false)
        assert.equal(buttons(ar ? 'دخول ولي الأمر' : 'Parent sign-in').length,1)
        assert.equal(feedback(),'')
        assert.match(text(),ar ? /استلمنا طلبك/ : /Request received/)
        platform.OS = 'ios'
        allowed = false
        await press(copy)
        assert.match(String(feedback()),fallback)
        allowed = true
        await press(copy)
        assert.equal(announcements.at(-1),success)
        assert.deepEqual(writes,[reference,reference,reference])
        await render({name:'registered',activity:'football'},lang)
        assert.equal(buttons(copy).length,0)
      })
      platform.OS = 'web'
      writes.length = 0
      await suite.test(lang + ' restores the current step and requires separate consent for a matching new request', async () => {
        await React.act(async () => clearCatalogDrafts())
        const application = {name:'register',activity:'football',sub:'trial:review:first'} as const
        const key = draftKey(visitor,true,'football','trial')
        const form = {...example('football','first'),agreed:true}
        const save = ar ? 'احفظ على هذا الجهاز' : 'Save on this device'
        const resume = ar ? 'أكمل المسودة' : 'Resume draft'
        const before = submitted
        saveDraft(key,form)
        await render({...application,sub:'trial:options:first'},lang)
        await render({name:'program',activity:'football'},lang)
        assert.ok(text().includes(stageTitle(translate,'options')))
        await press(resume)
        assert.deepEqual(next,{...application,sub:'trial:options:first'})
        await render(next,lang)
        await press(ar ? 'راجع الطلب' : 'Review request')
        await render(next,lang)
        await press(save)
        assert.equal(submitted,before+1)
        await render(next,lang)
        await React.act(async () => saveDraft(key,{...form,phone:'12025550123',agreed:false}))
        await render(application,lang)
        const repeat = () => [...controls].find(c => c.testID==='catalog-repeat-confirm')!
        assert.equal(buttons(save)[0].disabled,true)
        await React.act(async () => { await buttons(save)[0].onPress!() })
        assert.equal(submitted,before+1)
        await press(ar ? 'عرض مرجع الطلب السابق' : 'View previous request reference')
        assert.deepEqual(next,{name:'registered',activity:'football',id:reference})
        await React.act(async () => { repeat().onPress!() })
        const consent = [...controls].find(c => c.accessibilityRole==='checkbox' && !c.testID)!
        await React.act(async () => { consent.onPress!() })
        assert.equal(repeat().accessibilityState?.checked,true)
        assert.equal(buttons(save)[0].disabled,false)
        await press(save)
        assert.equal(submitted,before+2)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' never confirms a discarded sibling application on Back', async () => {
        const key = draftKey(visitor,false,'football','trial')
        const review = {name:'register',activity:'football',sub:'trial:review:first'} as const
        const form = {...example('football','first'),agreed:true}
        const before = submitted
        await React.act(async () => saveDraft(key,form))
        await render(review,lang,false)
        await press(ar ? 'أرسل الطلب للإدارة' : 'Send request to the office')
        await render(next,lang,false)
        await React.act(async () => saveDraft(key,{...form,name:'Sibling Example'}))
        await render(review,lang,false)
        await press(ar ? 'حذف المسودة' : 'Discard draft')
        await press(ar ? 'احذف المسودة' : 'Discard draft')
        await render(next,lang,false)
        await render(review,lang,false)
        assert.match(text(),ar ? /لا توجد مسودة مفتوحة/ : /There is no open draft/)
        assert.doesNotMatch(text(),ar ? /استلمنا طلبك/ : /We received your application/)
        await press(ar ? 'عرض مرجع الطلب السابق' : 'View previous request reference')
        assert.deepEqual(next,{name:'registered',activity:'football',id:reference})
        assert.equal(submitted,before+1)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' permits copying just the configured camp number outside the demo and recovers from denial', async () => {
        const route = {name:'program',activity:'camp'} as const
        const copy = ar ? 'نسخ رقم التحويل' : 'Copy transfer number'
        await render(route,lang,false)
        assert.match(text(),ar ? /لم يُنشر رقم التحويل/ : /No transfer number has been published/)
        assert.equal(buttons(copy).length,0)
        configured = '01' + '0'.repeat(9)
        await render(route,lang,true)
        assert.match(text(),ar ? /لا يوجد رقم تحويل في التجربة/ : /No transfer number in the demo/)
        assert.equal(buttons(copy).length,0)
        await render(route,lang,false)
        assert.ok([...controls].some(c => c.selectable && c.children === configured))
        assert.equal(writes.length,0)
        await press(copy)
        assert.deepEqual(writes,[configured])
        assert.match(text(),ar ? /لم يُحوّل أي مبلغ/ : /No money was transferred/)
        allowed = false
        await press(copy)
        assert.match(text(),ar ? /حدّد رقم التحويل وانسخه يدويًا/ : /Select the transfer number and copy it manually/)
        assert.deepEqual(writes,[configured])
        assert.equal(launches.length,0)
        allowed = true
        configured = ''
        writes.length = 0
      })
      await suite.test(lang + ' advances from the last field, edits a preferred term and requires a fresh confirmation', async () => {
        const before = submitted
        const nextStep = ar ? 'اختيار تفاصيل الطلب' : 'Choose request details'
        const review = ar ? 'راجع الطلب' : 'Review request'
        const confirm = () => [...controls].find(c => c.accessibilityRole === 'checkbox')!
        const submit = ar ? 'احفظ على هذا الجهاز' : 'Save on this device'
        const month = ar ? 'شهر كامل' : 'Full month'
        const half = ar ? 'نصف شهر' : 'Half month'
        await render({name:'register',activity:'online',sub:'join:student:first'},lang)
        await press(nextStep)
        assert.match(text(),ar ? /اكتب الاسم بالحروف/ : /Enter a name using letters/)
        await press(ar ? 'املأ ببيانات تجريبية' : 'Use sample details')
        const last = [...controls].find(c => c.accessibilityLabel === (ar ? 'محل الإقامة (المدينة والبلد)' : 'Residence (city and country)'))
        assert.ok(last?.onSubmitEditing)
        await React.act(async () => { await last.onSubmitEditing!() })
        assert.deepEqual(next,{name:'register',activity:'online',sub:'join:options:first'})
        await render(next,lang)
        await press(month)
        await press(review)
        await render(next,lang)
        assert.ok(text().includes(month))
        await React.act(async () => { confirm().onPress!() })
        assert.equal(confirm().accessibilityState?.checked,true)
        await press(ar ? 'تعديل تفاصيل الطلب' : 'Edit request details')
        await render(next,lang)
        assert.equal(buttons(month)[0].accessibilityState?.selected,true)
        await press(half)
        await press(review)
        await render(next,lang)
        assert.ok(text().includes(half) && !text().includes(month))
        assert.equal(confirm().accessibilityState?.checked,false)
        await press(submit)
        assert.equal(submitted,before)
        await React.act(async () => { confirm().onPress!() })
        await press(submit)
        assert.equal(submitted,before+1)
        await render(next,lang)
        await press(ar ? 'معاينة الطلب لواتساب' : 'Preview application for WhatsApp')
        await render(next,lang)
        assert.ok(text().includes(half) && !text().includes(month))
        assert.equal(launches.length,0)
        await React.act(async () => clearCatalogDrafts())
      })
      await suite.test(lang + ' previews the received request in-app, never opens demo data and requires explicit launch', async () => {
        const preview = ar ? 'معاينة الطلب لواتساب' : 'Preview application for WhatsApp'
        const launch = ar ? 'فتح المسودة في واتساب' : 'Open in WhatsApp'
        for (const mode of ['demo','web','android']) {
          const demo = mode === 'demo'
          const before = submitted
          platform.OS = mode === 'android' ? 'android' : 'web'
          const form = {...example('online','first'), agreed:true, notes:'Same & exact ?text=1# + 🌟'}
          const review = {name:'register',activity:'online',sub:'join:review:first'} as const
          saveDraft(draftKey(visitor,demo,'online','join'),form)
          await render(review,lang,demo)
          await press(demo ? ar ? 'احفظ على هذا الجهاز' : 'Save on this device' : ar ? 'أرسل الطلب للإدارة' : 'Send request to the office')
          assert.equal(submitted,before+1)
          await render(next,lang,demo)
          assert.equal(buttons(launch).length,0)
          assert.ok(!text().includes(form.email))
          await press(preview)
          assert.deepEqual(next,{name:'registered',activity:'online',id:reference,sub:'whatsapp'})
          await render(next,lang,demo)
          const message = [...controls].find(c => c.testID === 'catalog-whatsapp-text')?.children
          assert.ok(typeof message === 'string')
          assert.ok(message.includes(form.email) && message.includes(form.notes) && message.includes(reference))
          assert.ok(!message.includes(generated))
          assert.equal(launches.length,0)
          assert.deepEqual(writes,[])
          if (demo) assert.equal(buttons(launch).length,0)
          else {
            await press(launch)
            const [url,...args] = launches[0]
            assert.deepEqual(args,mode === 'web' ? ['_blank','noopener,noreferrer'] : [])
            assert.equal(new URL(url).searchParams.get('text'),message)
            assert.equal(new URL(url).pathname, '/' + destinations(a => a).online.recipient.slice(1))
            assert.equal(buttons(launch)[0].disabled,true)
            assert.equal(launches.length,1)
            launches.length = 0
          }
          await render(review,lang,demo)
          await press(ar ? 'عرض مرجع الطلب السابق' : 'View previous request reference')
          assert.deepEqual(next,{name:'registered',activity:'online',id:reference})
          assert.equal(submitted,before+1)
          await React.act(async () => clearCatalogDrafts())
          await render({...next,sub:'whatsapp'},lang,demo)
          assert.ok(!text().includes(form.name))
          assert.equal(buttons(launch).length,0)
        }
      })
      clearCatalogDrafts()
      platform.OS = 'web'
      writes.length = 0
    }
  } finally {
    await React.act(async () => root.unmount())
    clearCatalogDrafts()
  }
})
