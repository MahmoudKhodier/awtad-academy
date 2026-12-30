import {useCallback, useEffect, useRef, useState} from 'react'
import { BackHandler, Linking, Platform } from 'react-native'
import type {Activity,Role,Route,RouteName,T} from './types'
import {parseStep} from '../catalog/application'
export const names:Record<RouteName,[string,string]>={
 home:['أكاديمية أوتاد','Awtad Academy'],programs:['أنشطة الأكاديمية','Programs'],program:['تفاصيل النشاط','Program details'],register:['طلب الالتحاق','Application'],registered:['متابعة الطلب','Your application'],login:['اختيار الحساب','Choose an account'],activate:['تفعيل الحساب','Activate account'],privacy:['الخصوصية','Privacy'],refund:['الاسترداد والإلغاء','Refunds and cancellations'],contact:['تواصل معنا','Contact us'],about:['عن الأكاديمية','About Awtad'],help:['المساعدة','Help'],search:['البحث','Search'],
 today:['اليوم','Today'],schedule:['المواعيد','Schedule'],lesson:['تفاصيل الحلقة','Lesson details'],excuse:['الاعتذار عن حلقة','Excuse an absence'],change:['تغيير الموعد','Schedule change'],plan:['خطة الورد','Study plan'],reports:['التقارير','Reports'],report:['تقرير الحلقة','Lesson report'],family:['حساب الأسرة','Family'],profile:['ملف الطالب','Student profile'],link:['ربط أخ أو أخت','Link a sibling'],email:['تغيير البريد','Change email'],
 learning:['مصحف الطالب','Study Quran'],notices:['الإشعارات','Notifications'],subscriptions:['الاشتراك','Subscription'],request:['طلباتي','My requests'],attendance:['تسجيل الحضور','Attendance'],roster:['الطلاب','Students'],evaluate:['تقييم الحلقة','Assess lesson'],work:['مهام اليوم','Daily tasks'],requests:['طلبات الأسر','Family requests'],enrollments:['طلبات الالتحاق','Applications'],oversight:['المتابعة','Overview'],staff:['فريق العمل','Staff'],settings:['الإعدادات','Settings'],createSession:['جدولة حصة','Schedule a lesson'],student:['بيانات الطالب','Student details'],staffReport:['تقرير العمل','Staff report'],payments:['المدفوعات','Payments'],payroll:['الرواتب','Payroll'],finance:['المالية','Finance'],messages:['الرسائل','Messages'],library:['المكتبة','Library'],faculty:['ملف المعلم','Teacher profile'],availability:['المواعيد المتاحة','Availability'],quality:['المتابعة والتقييم','Quality and feedback'],tools:['كل الخدمات','All services'],rules:['نظام الحلقات','Circle rules'],archive:['الأرشيف','Archive']
}
export const roleLabels:Record<Role,[string,string]>={visitor:['زائر','Visitor'],parent:['الطالب ووليّ الأمر','Student and family'],teacher:['المعلّم','Teacher'],coordinator:['الإداري','Coordinator'],manager:['الإدارة','Management']}
export const label=(t:T,name:RouteName)=>t(...names[name])
export const publicPages:RouteName[]=['home','programs','program','register','registered','login','activate','privacy','refund','contact','about','rules','help','search','settings']
export const services:Record<Role,RouteName[]>={
 visitor:['home','programs','login','register','about','contact','help','privacy','refund','rules','settings','search'],
 parent:['today','schedule','plan','learning','reports','messages','family','notices','availability','request','subscriptions','payments','quality','library','profile','change','excuse','link','email','lesson','report','tools'],
 teacher:['today','schedule','roster','reports','learning','messages','library','availability','quality','faculty','payroll','lesson','evaluate','attendance','student','createSession','report','tools'],
 coordinator:['today','requests','enrollments','work','schedule','roster','messages','availability','payments','library','faculty','quality','payroll','lesson','student','createSession','change','tools'],
 manager:['today','oversight','staff','work','requests','enrollments','schedule','roster','availability','messages','faculty','quality','payments','finance','payroll','library','lesson','student','createSession','staffReport','change','tools']
}
export const canOpen=(role:Role,name:RouteName)=>publicPages.includes(name)||services[role].includes(name)
export const rootFor=(role:Role):Route=>({name:role==='visitor'?'home':'today'})
export function sharePath(route:Route){
 if(route.name==='program'&&route.activity)return '#program/'+route.activity
 return '#'+route.name
}
export function parsePublicLink(link:string):Route|undefined{
 // An invitation carries a one-time code. sharePath leaves it out, so opening
 // the link removes the code from the address bar and the browser history.
 const invitation=link.match(/(?:^#|^awtad:\/\/|#)activate\/([a-z0-9-]{12,20})$/i)
 if(invitation)return {name:'activate',sub:invitation[1]}
 const match=link.match(/(?:^#|^awtad:\/\/|#)program\/(online|onsite|camp|football|course|nursery)$/)
 if(match)return {name:'program',activity:match[1] as Activity}
 const name=link.replace(/^.*#/,'').replace(/^awtad:\/\//,'') as RouteName
 if(publicPages.includes(name)&&!['registered','register','program'].includes(name))return {name}
}
const web=Platform.OS==='web'&&typeof window!=='undefined'
function initialRoute(role:Role){
 if(!web)return rootFor(role)
 const hash=window.location.hash
 const publicRoute=parsePublicLink(hash)
 if(publicRoute)return publicRoute
 const name=hash.slice(1) as RouteName
 if(canOpen(role,name)&&!['registered','register','program','lesson','report','evaluate','student','staffReport','attendance'].includes(name))return {name}
 return rootFor(role)
}
type Goal = {name:RouteName;params?:Omit<Route,'name'>}
// A resumed application can start on any step. Reuse its first history slot
// when an earlier step was skipped, without crossing the page it resumed from.
function earlierApplicationStep(stack:Route[],at:number,next:Route){
 if(next.name!=='register'||!next.activity)return
 const activity=next.activity
 const {intent,stage}=parseStep(activity,next.sub)
 const steps=['student','options','review']
 const rank=(route:Route)=>{
   if(route.name!=='register'||(route.activity??'online')!==activity)return -1
   const step=parseStep(activity,route.sub)
   return step.intent===intent?steps.indexOf(step.stage):-1
 }
 const target=steps.indexOf(stage)
 if(rank(stack[at])<=target)return
 while(at>0&&rank(stack[at-1])>=target){
   at--
   if(rank(stack[at])===target)break
 }
 return at
}
export function useJourney(role:Role){
 // Expire events at the instant a navigation starts. Browser Back can defer
 // popstate, and the preceding page may still be mounted in that interval.
 const latest=useRef(0)
 const [{route,visit},show]=useState(()=>({route:initialRoute(role),visit:0}))
 const setRoute=useCallback((next:Route)=>show({route:next,visit:++latest.current}),[])
 const isCurrent=()=>latest.current===visit
 const stack=useRef<Route[]>([route]),at=useRef(0),currentRole=useRef(role),stamp=useRef(0)
 const reset=useCallback((next:Route)=>{
   stamp.current+=1
   stack.current=[next];at.current=0
   setRoute(next)
   if(web)window.history.replaceState({aw:true,pos:0,stamp:stamp.current},'',sharePath(next))
 },[])
 const go=useCallback((name:RouteName,params?:Goal['params'])=>{
    const next:Route={name,...params}
    if(!canOpen(currentRole.current,next.name))return
    const previous=stack.current[at.current]
    if(JSON.stringify(next)===JSON.stringify(previous))return
    const step=earlierApplicationStep(stack.current,at.current,next)
    if(step!==undefined){
      // All steps share #register. Only the in-memory route needs replacing.
      stack.current[step]=next
      if(web&&step<at.current){latest.current++;window.history.go(step-at.current)}
      else {at.current=step;setRoute(next)}
      return
    }
    stack.current=stack.current.slice(0,at.current+1).concat(next);at.current++
    if(web)window.history.pushState({aw:true,pos:at.current,stamp:stamp.current},'',sharePath(next))
    setRoute(next)
 },[])
 const back=useCallback(()=>{
   if(at.current===0){
     if(stack.current[0].name!==rootFor(currentRole.current).name){reset(rootFor(currentRole.current));return true}
     return false
   }
   if(web&&window.history.state?.aw){latest.current++;window.history.back()}
   else {at.current--;setRoute(stack.current[at.current])}
   return true
 },[reset])
 useEffect(()=>{
   const changed=currentRole.current!==role
   currentRole.current=role
   if(changed)reset(rootFor(role))
   else if(web)window.history.replaceState({aw:true,pos:at.current,stamp:stamp.current},'',sharePath(stack.current[at.current]))
   const onPop=(event:PopStateEvent)=>{
     const state=event.state
     if(state?.aw&&state.stamp===stamp.current&&stack.current[state.pos]){
       at.current=state.pos;setRoute(stack.current[at.current])
     }else reset(parsePublicLink(window.location.hash)??rootFor(currentRole.current))
   }
   if(web){
     window.addEventListener('popstate',onPop)
     return ()=>window.removeEventListener('popstate',onPop)
   }
   const sub=BackHandler.addEventListener('hardwareBackPress',back)
   const onLink=({url}:{url:string})=>{const link=parsePublicLink(url);if(link)go(link.name,link)}
   const events=Linking.addEventListener('url',onLink)
   if(!changed)void Linking.getInitialURL().then(url=>{if(url)onLink({url})}).catch(()=>{})
   return ()=>{events.remove();sub.remove()}
 },[role,back,go,reset])
 useEffect(()=>{
   if(!web)return
   const handler=(e:KeyboardEvent)=>{
     if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||document.querySelector('[role=dialog], [aria-modal=true]'))return
     if(e.key==='Escape'){if(back())e.preventDefault();return}
     if(e.key==='F2'){e.preventDefault();go('search');return}
     if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&e.target.type!=='submit'&&e.target.enterKeyHint!=='done'){
       const inputs=Array.from(document.querySelectorAll<HTMLInputElement>('input:not([disabled]),textarea:not([disabled])')).filter(i=>i.getClientRects().length)
       const n=inputs.indexOf(e.target)
       if(n>=0&&inputs[n+1]){e.preventDefault();inputs[n+1].focus()}
     }
   }
   document.addEventListener('keydown',handler)
   return ()=>document.removeEventListener('keydown',handler)
 },[back,go])
 return {isCurrent,route:canOpen(role,route.name)?route:rootFor(role),go,back,reset,showBack:at.current>0||route.name!==rootFor(role).name}
}
