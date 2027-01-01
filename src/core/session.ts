import {useEffect,useRef,useState} from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {api,demo,type LoginFields,type ResponseData} from './client'
import type {Academy,Lang,Mutation,Registration,Role,T} from './types'
import {createDemo,demoActor,emptyAcademy,visitor} from './seed'
import {photoAvailable,visiblePhoto} from '../community/training'
import {libraryUpload, matchesFile, referencesFile} from '../community/libraryFile'
import {workspace} from '../community/model'
import {loadLocal,readLocalFile,restoreToken,saveToken,storeLocal} from './local'
import {applyBatch,StaleData} from './records'
import {maintainSchool} from './maintenance'
import {validLessonCompletions} from './lessonTime'
import {prepareWithdrawals} from '../requests/withdrawal'
import {assertDemoBilling} from '../billing/guards'
import {demoBookings} from '../requests/reservations'
import {withMovedExcuses} from '../requests/movedExcuses'
import {allowsRequiredUpdates} from '../requirements/model'
import {clearPushDevice, type PushRequest} from '../push/client'
import type {GuardianRequest, GuardianResult} from '../guardians/client'
import type {IntegrationRequest, IntegrationResult} from '../integrations/client'
import type {InsightsRequest, UsageSnapshot} from '../insights/client'
import type {AccountsRequest, AccountsResult} from '../onboarding/client'

// A stale tab may have already made the same clock decision. Always prefer
// its committed state to replaying maintenance against an obsolete snapshot.
async function advanceDemo(base:Academy){
 const next=maintainSchool(base,new Date())
 if(!next.changes.length)return base
 try{await storeLocal(next.data,base.revision);return next.data}
 catch(e){
   if(e instanceof StaleData)return (await loadLocal())??base
   throw e
 }
}

const langKey='awtad.lang'
const themeKey='awtad.theme'
export type Theme='light'|'dark'|'system'
const prefKey='awtad.demo.role.v1'
const childKey='awtad.demo.child'
function lostAccess(error:unknown){
 return error instanceof Error&&(error.message==='UNAUTHORIZED'||error.message==='ACCESS_REVOKED')
}
// A conflict can be caused by a transfer. A previous read is no longer
// sufficient authority to display that child's records or export their files.
function accessReduced(before:ResponseData,after:ResponseData){
 const {actor,data}=before
 if(actor.role==='visitor')return false
 if(actor.id!==after.actor.id||actor.role!==after.actor.role||actor.branchScope!==after.actor.branchScope)return true
 const students=new Set(after.actor.studentIds)
 if(actor.studentIds.some(id=>!students.has(id)))return true
 return (Object.keys(data) as (keyof Academy)[]).some(name=>{
   if(name==='revision'||name==='sharedTuition'||!data[name].length)return false
   const now=new Set(after.data[name].map(row=>row.id))
   return data[name].some(row=>!now.has(row.id))
 })
}
function explain(error:unknown,t:T){
 const code=error instanceof Error?error.message:''
 switch (code) {
   case 'UNAUTHORIZED':return t('تعذّر الدخول. راجع البيانات أو سجّل الدخول من جديد.','Check the details or sign in again.')
   case 'ACCESS_REVOKED':return t('تغيّرت صلاحية الحساب. راجع الإدارة قبل تسجيل الدخول مجددًا.','Account access changed. Contact the office before signing in again.')
   case 'SCOPE_CHANGED':return t('تغيّرت السجلات المتاحة لك. عرضنا البيانات الحالية ولم يُحفظ التعديل.','Your available records changed. The latest records are shown. Your edit was not saved.')
   case 'TRANSFER_REVIEW':return t('للطالب حصص جماعية سابقة لم تكتمل تقاريرها، وفيها طلاب من فرع آخر. اطلب من المدير إتمام النقل.','This student has unfinished group lessons with students from another branch. Ask a manager to make this transfer.')
   case 'MANAGER_REVIEW':return t('يحتاج هذا الإيصال إلى مراجعة المدير. لم يُعتمد ولم يُضف للإيرادات.','A manager needs to review this receipt. It was not approved or counted as income.')
   case 'ACTIVATION':return t('كود التفعيل غير صحيح أو استُخدم أو انتهت مدته. اطلب من الأكاديمية كودًا جديدًا.','This code is wrong, already used or expired. Ask the academy for a new one.')
   case 'PASSWORD':return t('اختر كلمة مرور أطول وأصعب في التخمين.','Choose a longer password that is harder to guess.')
   case 'INVALID':return t('راجع الحقول والموعد المختار ثم أعد المحاولة.','Check the fields and time, then try again.')
   case 'RATE_LIMIT':return t('محاولات كثيرة. انتظر قليلًا ثم حاول من جديد.','Too many attempts. Wait a moment and try again.')
   case 'FORBIDDEN':return t('العملية غير متاحة لهذا الحساب. راجع الإدارة.','This action is unavailable for this account. Contact the office.')
   case 'TOO_LARGE':return t('حجم الملف كبير. اختر ملفًا أصغر وأعد المحاولة.','Choose a smaller file and try again.')
   case 'CONFIG':return t('عنوان خدمة المدرسة غير صالح. راجع مسؤول التطبيق.','The school service address is invalid. Contact the administrator.')
   case 'CONFLICT':return t('تغيّرت البيانات منذ فتح الصفحة. راجع التحديث قبل الحفظ.','The record has changed. Review the update before saving.')
   default:return demo?t('تعذّر الحفظ على الجهاز. تأكد من وجود مساحة ومن السماح للتطبيق بحفظ البيانات.','Could not save on this device. Check free space and storage access.'):t('تعذّر الوصول إلى الأكاديمية. راجع اتصال الإنترنت ثم أعد المحاولة.','Could not reach the academy. Check your connection and try again.')
 }
}
export type Session=ReturnType<typeof useSession>
// Only unsent text may survive an ambiguous offline check in this mounted
// session. Never retain evidence, a decision, or an entire prior snapshot.
type PendingReply={reviewer:string;branch?:string;id:string;studentId?:string;createdAt:string;text:string}
type Collision={fresh:ResponseData;changes:Mutation[];base:Academy}
type LoginOptions={loginStatus:'demo'|'checking'|'ready'|'unavailable';emailLogin:boolean;googleLogin:boolean}
export function useSession(cancelReminders?:()=>Promise<void>){
 async function releaseDevice(){
   await Promise.all([clearPushDevice(api.push).catch(()=>{}),cancelReminders?.().catch(()=>{})])
 }
 const [lang,setLang]=useState<Lang>('ar')
 const [theme,setTheme]=useState<Theme>('system')
 const t:T=(ar,en)=>lang==='ar'?ar:en
 const [ready,setReady]=useState(false)
 const [blocked,setBlocked]=useState(false)
 const [busy,setBusy]=useState(false), [error,setError]=useState(''),[notice,setNotice]=useState('')
 const [loginOptions,renderLoginOptions]=useState<LoginOptions>({loginStatus:demo?'demo':'checking',emailLogin:false,googleLogin:false})
 const options=useRef(loginOptions)
 const healthCheck=useRef<symbol|undefined>(undefined)
 const [collision,showCollision]=useState<Collision>()
 const currentCollision=useRef<Collision|undefined>(undefined)
 function setCollision(value:Collision|undefined){currentCollision.current=value;showCollision(value)}
 const [doc,setDoc]=useState<ResponseData>({actor:visitor,data:emptyAcademy()})
 const [viewVersion,setViewVersion]=useState(0)
 const [accessCheck,setAccessCheck]=useState<Promise<void>>()
 const checking=useRef(false)
 const selected=useRef('')
 const [child,renderChild]=useState('')
 function setChild(id:string){selected.current=id;renderChild(id)}
 const ref=useRef(doc),token=useRef(''),lock=useRef(false),active=useRef(true)
 const toastTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 const [retries,setRetries]=useState(0)
 const totalRecoveries=useRef(0)
 const recovery=totalRecoveries.current
 const pendingReply=useRef<PendingReply|undefined>(undefined)
 const [receiptReply,setReceiptReply]=useState<{id:string;text:string}>()
 function retry(){
   if(recovery===totalRecoveries.current&&(blocked||ref.current.actor.role==='visitor'))setRetries(n=>n+1)
 }
 const update=(next:ResponseData)=>{
   setReceiptReply(undefined)
   if(!demo&&accessReduced(ref.current,next)){
     setCollision(undefined)
     setViewVersion(n=>n+1)
   }
   ref.current=next
   setDoc(next)
   setChild(next.actor.studentIds.includes(selected.current)?selected.current:next.actor.studentIds[0]??'')
 }
 const localView=(data:Academy,role:Role=ref.current.actor.role):ResponseData=>({data,actor:demoActor(role,data)})
 const toast=(text:string)=>{
   if(toastTimer.current)clearTimeout(toastTimer.current)
   setNotice(text)
   if(text)toastTimer.current=setTimeout(()=>setNotice(''),4500)
 }
 const clear=()=>{setError('');toast('')}
 function setLoginOptions(next:LoginOptions){
   options.current=next
   renderLoginOptions(next)
 }
 // Retain the last confirmed options during an outage so an open code form
 // stays intact. Only a successful health check may remove a sign-in method.
 function loginDisconnected(){
   if(demo||!active.current)return
   healthCheck.current=undefined
   setLoginOptions({...options.current,loginStatus:'unavailable'})
 }
 async function checkLoginOptions(){
   if(demo||!active.current||healthCheck.current)return
   const check=Symbol()
   healthCheck.current=check
   setLoginOptions({...options.current,loginStatus:'checking'})
   try{
     const h=await api.health()
     if(healthCheck.current!==check)return
     // Older services report only {ok:true} and accept account passwords.
     if(h?.ok!==true||[h.emailLogin,h.googleLogin].some(flag=>flag!==undefined&&typeof flag!=='boolean')){
       loginDisconnected()
       return
     }
     setLoginOptions({loginStatus:'ready',emailLogin:h.emailLogin===true,googleLogin:h.googleLogin===true})
   }catch{
     if(healthCheck.current===check)loginDisconnected()
   }finally{
     if(healthCheck.current===check)healthCheck.current=undefined
   }
 }
 function loginEnabled(flag:'emailLogin'|'googleLogin'){
   return options.current.loginStatus==='ready'&&options.current[flag]
 }
 async function loginRequest<R>(request:Promise<R>){
   const startedWith=options.current
   try{return await request}
   catch(e){
     const offline=e instanceof TypeError||e instanceof Error&&(e.name==='AbortError'||['NETWORK','INTERNAL'].includes(e.message))
     if(offline&&startedWith===options.current)loginDisconnected()
     throw e
   }
 }
 useEffect(()=>{
  active.current=true
  let cancelled=false
  async function boot(){
    setBlocked(false);setReady(false);clear()
    const [language,look]=await Promise.all([langKey,themeKey].map(key=>AsyncStorage.getItem(key).catch(()=>undefined)))
    if(cancelled)return
    if(language==='en'||language==='ar')setLang(language)
    if(look==='light'||look==='dark')setTheme(look)
    if(demo){
      const [saved,storedRole,studentId]=await Promise.all([loadLocal(),AsyncStorage.getItem(prefKey),AsyncStorage.getItem(childKey)])
      if(cancelled)return
      const role=storedRole&&['parent','teacher','coordinator','manager','visitor'].includes(storedRole)?storedRole as Role:'parent'
      const data=await advanceDemo(saved??createDemo())
      if(cancelled)return
      const session=localView(data,role)
      update(session)
      if(studentId&&session.actor.studentIds.includes(studentId))setChild(studentId)
    }else{
      void checkLoginOptions()
      // Web deliberately never persists tokens. A same-page retry can still
      // revalidate the credential already in memory without signing in again.
      const key=token.current||await restoreToken()
      if(key){
        try{
          const session=await api.state(key)
          if(!cancelled){
            token.current=key
            update(session)
            const draft=pendingReply.current
            pendingReply.current=undefined
            if(draft&&session.actor.role==='coordinator'&&session.actor.id===draft.reviewer&&
              session.actor.branchScope===draft.branch&&session.data.entries.some(row=>
                row.id===draft.id&&row.kind==='receipt'&&row.createdAt===draft.createdAt&&
                row.studentId===draft.studentId&&row.fields.status==='pending')){
              setReceiptReply({id:draft.id,text:draft.text})
            }
          }
        }catch(e){
          if(cancelled)return
          if(!lostAccess(e))throw e
          token.current=''
          pendingReply.current=undefined
          if(ref.current.actor.role!=='visitor')update({actor:visitor,data:emptyAcademy()})
          setCollision(undefined)
          await Promise.all([saveToken().catch(()=>{}), releaseDevice()])
          if(!cancelled&&retries)setError(explain(e,t))
        }
      }
    }
    if(!cancelled){totalRecoveries.current++;setReady(true)}
  }
  boot().catch(()=>{if(!cancelled)setBlocked(true)})
  return ()=>{cancelled=true;active.current=false;healthCheck.current=undefined;if(toastTimer.current)clearTimeout(toastTimer.current)}
 },[retries])
 useEffect(()=>{
   if(!ready||!demo)return
   const timer=setInterval(()=>{
     if(!active.current||lock.current||currentCollision.current)return
     const base=ref.current
     void advanceDemo(base.data).then(next=>{
       if(next!==base.data&&active.current&&!lock.current&&ref.current===base)
         update(localView(next))
     }).catch(e=>{if(active.current&&ref.current===base)setError(explain(e,t))})
   },60000)
   return ()=>clearInterval(timer)
 },[ready,lang])
 async function guard<R>(work:()=>Promise<R>,fallback:R){
   if(lock.current)return fallback
   lock.current=true;setBusy(true);clear()
   try{return await work()}
   catch(e){
     if(!demo&&token.current&&lostAccess(e)){
       token.current=''
       update({actor:visitor,data:emptyAcademy()})
       setChild('')
       setCollision(undefined)
       await Promise.all([saveToken().catch(()=>{}), releaseDevice()])
     }
     if(active.current)setError(explain(e,t))
     return fallback
   }finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function latest(){
    return demo?localView(await advanceDemo(await loadLocal()??ref.current.data)):api.state(token.current)
 }
 const refresh=()=>guard(async()=>{
   update(await latest()); setCollision(undefined)
   toast(t('البيانات محدّثة','Up to date'))
   return true
 },false)
 async function commit(base:Academy,changes:Mutation[],attachment?:string):Promise<ResponseData>{
   const file=attachment===undefined?undefined:libraryUpload(changes,attachment)
   if(attachment!==undefined&&!file)throw new Error('INVALID')
   if(!demo){
     const {actor}=ref.current
     const branch=actor.role==='coordinator'?actor.branchScope??null:undefined
     if(file)return api.saveMaterial(token.current,base.revision,changes,file.attachment,branch)
     return api.save(token.current,base.revision,changes,branch)
   }
   const actor=ref.current.actor
   if(!allowsRequiredUpdates(actor,base,changes))throw new Error('FORBIDDEN')
   if(await advanceDemo(base)!==base)throw new StaleData()
   const now=new Date()
   if(!prepareWithdrawals(base,changes,actor,now))throw new Error('INVALID')
   if(!validLessonCompletions(base,changes,now))throw new Error('INVALID')
   const applied=applyBatch(base,withMovedExcuses(base,demoBookings(base,changes,actor,now),actor.id,now))
   assertDemoBilling(base,applied,changes,now)
   const next=maintainSchool(applied,now).data
   next.revision=base.revision+1
   await storeLocal(next,base.revision,file)
   return localView(next)
 }
 const save=(changes:Mutation[],attachment?:string)=>guard(async()=>{
   if(!changes.length)return true
   if(doc!==ref.current||currentCollision.current){setError(explain(new StaleData(),t));return false}
   const base=ref.current.data
   try{
     update(await commit(base,changes,attachment))
   }catch(e){
     const coordinator=!demo&&doc.actor.role==='coordinator'
     const reassigned=coordinator&&e instanceof Error&&e.message==='SCOPE_CHANGED'
     // Servers predating the branch precondition can return a plain edit denial.
     const checkOlder=coordinator&&doc.actor.branchScope===undefined&&e instanceof Error&&e.message==='FORBIDDEN'
     if(!(e instanceof StaleData)&&!reassigned&&!checkOlder)throw e
     // A 409 may describe either a new note or a transfer. Hide the whole
     // screen while rechecking and block queued actions before React commits.
     // On an explicit reassignment discard the previous document immediately.
     if(coordinator){
       checking.current=true
       if(reassigned)update({actor:visitor,data:emptyAcademy()})
     }
     const read=latest()
     if(coordinator)setAccessCheck(read.then(()=>{},()=>{}))
     let fresh:ResponseData
     try{fresh=await read}catch(readError){
       if(coordinator&&!lostAccess(readError)){
         // Do not retain potentially revoked proofs while a recheck is offline.
         // Retry will restore the same token and request an authorized snapshot.
         const changed=changes.length===1?changes[0]:undefined
         const row=changed?.collection==='entries'?changed.record:undefined
         if(!reassigned&&row?.kind==='receipt'&&row.fields.response?.trim()){
           pendingReply.current={reviewer:doc.actor.id,branch:doc.actor.branchScope,
             id:row.id,studentId:row.studentId,createdAt:row.createdAt,text:row.fields.response.slice(0,500)}
         }
         update({actor:visitor,data:emptyAcademy()});setReady(false);setBlocked(true)
       }
       throw readError
     }finally{
       if(coordinator){checking.current=false;setAccessCheck(undefined)}
     }
     if(!demo&&(reassigned||accessReduced(doc,fresh))){
       update(fresh);setCollision(undefined)
       throw new Error('SCOPE_CHANGED')
     }
     if(checkOlder)throw e
     // A single changed row can invalidate other records in the same decision.
     // Never replay an earlier confirmation against a different snapshot.
     setCollision({base,fresh,changes})
     throw e
   }
   return true
 },false)
 function loadFresh(){
   if(!collision||currentCollision.current!==collision||doc!==ref.current||lock.current||ref.current.data!==collision.base)return
   update(collision.fresh);setCollision(undefined);clear()
   toast(t('تم تحديث البيانات. راجع ما كتبته قبل الحفظ.','Updated. Check your entries before saving.'))
 }
 const register=(registration:Registration)=>guard<string|undefined>(async()=>{
    if(!demo)return (await api.register(registration)).id
    const current=await latest()
    update(await commit(current.data,[{collection:'registrations',record:registration}]))
    return registration.id
 },undefined)
 const signIn=(fields:LoginFields)=>guard(async()=>{
   if(demo){
     const local=localView(await advanceDemo(await loadLocal()??ref.current.data),fields.role)
     if(fields.role!=='visitor'&&local.actor.role==='visitor')throw new Error('FORBIDDEN')
     await AsyncStorage.setItem(prefKey,fields.role)
     update(local)
   }else{
     if(fields.email&&!loginEnabled('emailLogin'))return false
     const response=await loginRequest(api.login(fields))
     await releaseDevice()
     await saveToken(response.token)
     token.current=response.token
     update({data:response.data,actor:response.actor})
   }
   setCollision(undefined)
   return true
 },false)
 // The code is a one-time credential. It is checked, used once and never stored.
 const checkActivation=(code:string)=>guard(async()=>demo?undefined:api.checkActivation(code),undefined)
 const activate=(code:string,password:string)=>guard(async()=>{
   if(demo)return false
   const response=await api.activate(code,password)
   await releaseDevice()
   await saveToken(response.token)
   token.current=response.token
   update({data:response.data,actor:response.actor})
   setCollision(undefined)
   return true
 },false)
 const beginGoogle=async(code:string)=>{
   if(!loginEnabled('googleLogin'))throw new Error('FORBIDDEN')
   return loginRequest(api.googleChallenge(code))
 }
 const signInGoogle=(challenge:string,credential:string)=>guard(async()=>{
   if(!loginEnabled('googleLogin')||!challenge||!credential)return false
   const response=await loginRequest(api.googleVerify(challenge,credential))
   await releaseDevice()
   await saveToken(response.token)
   token.current=response.token
   update({data:response.data,actor:response.actor})
   setCollision(undefined)
   return true
 },false)
 const requestEmail=(email:string,code:string)=>guard(async()=>{
   if(!loginEnabled('emailLogin'))return false
   return (await loginRequest(api.requestEmail(email,code))).ok
 },false)
 const logout=()=>guard(async()=>{
   if(demo){update(localView(ref.current.data,'visitor'));setCollision(undefined);await AsyncStorage.setItem(prefKey,'visitor')}
   else{
      const previous=token.current
      token.current='';update({data:emptyAcademy(),actor:visitor});setChild('');setCollision(undefined)
      const revoke=previous?api.logout(previous).catch(()=>setError(t('خرجت من هذا الجهاز. تعذّر إنهاء الجلسة على الخادم.','Signed out here. Could not revoke the server session.'))):undefined
      await Promise.all([revoke,releaseDevice(),saveToken().catch(()=>setError(t('تم الخروج. تعذّر مسح مفتاح الدخول المحفوظ من الجهاز.','Signed out. Could not remove the saved session key on this device.')))])
   }
   setCollision(undefined)
   return true
 },false)
 function selectStudent(id:string){
   if(doc!==ref.current||child!==selected.current||!ref.current.actor.studentIds.includes(id))return
   setChild(id)
   if(demo&&ref.current.actor.role==='parent')void AsyncStorage.setItem(childKey,id).catch(()=>{})
 }
 function language(next:Lang){
   setLang(next)
   void AsyncStorage.setItem(langKey,next).catch(()=>{})
 }
 function appearance(next:Theme){
   setTheme(next)
   void AsyncStorage.setItem(themeKey,next).catch(()=>{})
 }
 const student=doc.actor.role==='parent'?doc.data.students.find(s=>s.id===child):undefined
 const viewCurrent=()=>active.current&&!checking.current&&ref.current===doc&&selected.current===child
 // Capture the token once per view. An old permission prompt or upload cannot
 // enroll the next family to sign into the same browser or device.
 const key=demo?'':token.current
 const push:PushRequest|undefined=key&&['teacher','parent'].includes(doc.actor.role)
   ? payload=>api.push(key,payload):undefined
 const guardian:GuardianRequest|undefined=key&&doc.actor.role==='parent'?payload=>guard<GuardianResult|undefined>(async()=>{
   if(!viewCurrent()||currentCollision.current||key!==token.current)return
   try{
     const result=await api.guardian(key,payload)
     if(!active.current||key!==token.current)return
     if(result.kind==='changed'){
       token.current=''
       update({actor:visitor,data:emptyAcademy()});setChild('');setCollision(undefined)
       await Promise.all([saveToken().catch(()=>{}), releaseDevice()])
       toast(t('تغيّر بريد الدخول. سجّل الدخول بالبريد الجديد.','Sign-in email changed. Sign in with your new email.'))
     }else if(result.kind==='linked'){
       update(await api.state(key));setCollision(undefined)
     }
     return result
   }catch(e){
     if(lostAccess(e))throw e
     if(payload.action==='confirm-email'||payload.action==='confirm-link'){
       // A confirmation may have reached the server just before a disconnect.
       try{update(await api.state(key))}catch(check){if(lostAccess(check))throw check}
     }
     return {kind:'error',code:e instanceof Error?e.message:'NETWORK'}
   }
 },undefined):undefined
 const integration:IntegrationRequest|undefined=key&&doc.actor.role==='manager'?payload=>guard<IntegrationResult|undefined>(async()=>{
   if(!viewCurrent()||currentCollision.current||key!==token.current)return
   try{
     const result=await api.integration(key,payload)
     if(!viewCurrent()||key!==token.current)return
     if(result.kind==='saved')update({actor:result.actor,data:result.data})
     return result
   }catch(e){
     if(lostAccess(e))throw e
     return {kind:'error',code:e instanceof Error?e.message:'NETWORK'}
   }
 },undefined):undefined
 const insights:InsightsRequest|undefined=key&&doc.actor.role==='manager'?()=>guard<UsageSnapshot|undefined>(async()=>{
   if(!viewCurrent()||currentCollision.current||key!==token.current)return
   const result=await api.insights(key)
   if(viewCurrent()&&key===token.current)return result
 },undefined):undefined
 const accounts:AccountsRequest|undefined=key&&doc.actor.role==='manager'?payload=>guard<AccountsResult|undefined>(async()=>{
   if(!viewCurrent()||currentCollision.current||key!==token.current)return
   try{
     const result=await api.accounts(key,payload)
     if(!active.current||key!==token.current)return
     // Invitation codes are returned once. Keep them even if the view moved on.
     if(result.kind==='changed')update({actor:result.actor,data:result.data})
     return result
   }catch(e){
     if(lostAccess(e))throw e
     // An import may have been saved just before a disconnect. Show the current
     // school so the manager can see it instead of uploading twice.
     if(e instanceof StaleData||payload.action!=='list'&&payload.action!=='check'){
       try{update(await api.state(key))}catch(check){if(lostAccess(check))throw check}
     }
     return {kind:'error',code:e instanceof StaleData?'CONFLICT':e instanceof Error?e.message:'NETWORK'}
   }
 },undefined):undefined
 const readLibraryFile=(entryId:string,fileKey:string)=>guard<string|undefined>(async()=>{
   if(!viewCurrent()||currentCollision.current)return
   const {resources,shared}=workspace(doc.data,doc.actor)
   const photo=doc.data.entries.find(e=>e.id===entryId&&e.kind==='trainingPhoto')
   const entry=photo??[...resources,...shared].find(e=>e.id===entryId)
   if(!entry||!referencesFile(entry,fileKey))return
   if(photo&&(!visiblePhoto(doc.data,doc.actor,photo)||!photoAvailable(doc.data,photo)))return
   if(doc.actor.role==='parent'&&entry.studentId!==child)return
   const source=demo?await readLocalFile(fileKey):(await api.readMaterial(token.current,entryId,fileKey)).attachment
   if(viewCurrent()&&matchesFile(entry.fields,source))return source
 },undefined)
 return {openings:demo?undefined:api.openings,guardian,integration,accounts,checkActivation,activate,push,insights,lang,t,language,theme,appearance,ready,blocked,accessCheck,viewCurrent,viewVersion,busy,readLibraryFile,clear,error,notice,toast,setError,collision,loadFresh,refresh,signIn,logout,selectStudent,save,register,requestEmail,...loginOptions,checkLoginOptions,loginDisconnected,beginGoogle,signInGoogle,student,demo,...doc,retry,receiptReply,replyOpened:()=>setReceiptReply(undefined)}
}
