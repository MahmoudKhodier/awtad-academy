import {createHash,randomBytes,randomUUID} from 'node:crypto'
import type {Academy,Lesson} from '../src/core/types.ts'
import {clockAt,parseDate} from '../src/core/time.ts'
import {activeTeacher,lessonLocked,overlap} from '../src/office/rules.ts'
import {cairoInstant} from '../src/requests/cairo.ts'
import type {Archive,IntegrationResult,MeetingPlan,Reconciliation,SheetLink} from '../src/integrations/client.ts'
import {linkState,meetingNumber,onlineLessons,reconcile,zoomId,type Evidence} from '../src/integrations/model.ts'
import {authenticate,throttle} from './auth.ts'
import type {BranchScopes} from './branches.ts'
import {allow,ApiError,check,retryLater} from './errors.ts'
import {save,sessionState} from './policy.ts'
import type {Store} from './store.ts'
import {id,object} from './validation.ts'
import {providerError,ZoomRejected,type IntegrationProviders,type ZoomProvider} from './integrationsProviders.ts'
import {parseFinance,parseSchedule,SheetIssue,spreadsheetId} from './integrationsSheets.ts'
export {configuredIntegrations,type IntegrationProviders} from './integrationsProviders.ts'

type Intent =
  | {action:'meeting'; plan:MeetingPlan; revision:number}
  | {action:'release'; lessonId:string; attempt:string; revision:number}
  | {action:'repair'; plan:MeetingPlan; linkDigest:string; revision:number}
  | {action:'link'|'unlink'; file:string; title:string; version:number}
  | {action:'finance'|'schedule'; month:string; link:SheetLink; digest:string; revision:number}
  | {action:'explain'; row:Reconciliation; key:string; revision:number}
type Pending={session:string; expires:number; intent:Intent}
const previews=new WeakMap<Store,Map<string,Pending>>()
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const monthNow=()=>clockAt().date.slice(0,7)
const failure=(code:string)=>new ApiError(422,code,'Review the connection and request a new preview.')
function current(ok:unknown):asserts ok {
  if (!ok) throw new ApiError(409,'CONFLICT','Data changed. Review a new preview.')
}
function available<T>(provider:T|undefined):T {
  if (!provider) throw failure('CONNECTION_OFF')
  return provider
}
async function external<T>(run:()=>Promise<T>):Promise<T> {
  try { return await run() }
  catch (e) { throw e instanceof ApiError ? e : providerError() }
}

function sheet(store:Store):SheetLink {
  const row=store.db.prepare('SELECT file,title,version FROM integration_sheet WHERE singleton=1').get()
  return row ? {file:String(row.file),title:String(row.title),version:Number(row.version)} : {file:'',title:'',version:0}
}

function attempts(store:Store) {
  return store.db.prepare('SELECT lesson,started,meeting FROM integration_zoom_attempts ORDER BY started').all().map(r=>({
    lessonId:String(r.lesson),started:new Date(Number(r.started)).toISOString(),...(r.meeting && {meeting:String(r.meeting)}),
  }))
}

function meetingFor(data:Academy,lessonId:string,provider:ZoomProvider):MeetingPlan {
  const l=data.lessons.find(row=>row.id===lessonId)
  if (!l || l.activity!=='online' || lessonLocked(data,l) || (cairoInstant(l.date,l.time)??0)<=Date.now() ||
      !activeTeacher(data,l.teacherId) || !l.studentIds.every(key=>data.students.some(s=>s.id===key && s.teacherId===l.teacherId)) ||
      data.lessons.some(other=>other.id!==lessonId && overlap(l,other))) throw failure('LESSON_LOCKED')
  const host=provider.host(l.teacherId)
  if (!host) throw failure('ZOOM_HOST')
  const replace=zoomId(l) || (linkState(l)==='missing' ? l.meetingId?.replace(/\s/g,'') : undefined)
  if (linkState(l)==='other' || (replace && !meetingNumber(replace))) throw failure('LINK_UNSUPPORTED')
  return {lessonId,host,topic:'Awtad · '+l.date+' '+l.time+' Cairo',date:l.date,time:l.time,
    duration:l.duration,...(replace && {replace})}
}

function proposedLink(old:Lesson, result:{meetingUrl:string;meetingId:string}) {
  const {browserUrl,...rest}=old
  const next={...rest,meetingUrl:result.meetingUrl,meetingId:result.meetingId}
  if (typeof next.meetingUrl!=='string' || next.meetingUrl.length>2048 || !meetingNumber(next.meetingId) ||
    zoomId(next)!==next.meetingId || !/^https:\/\/[^/]+\/j\/\d+\/?(?:\?pwd=[A-Za-z0-9._~%-]+)?$/i.test(next.meetingUrl))
    throw providerError('PROVIDER_RESPONSE')
  return next
}

function archived(row:Record<string,unknown>):Archive {
  return {id:String(row.id),month:String(row.month),file:String(row.file),title:String(row.title),
    actor:String(row.actor),saved:String(row.saved)}
}

export async function integrationRoute(store:Store,auth:string|undefined,client:string,payload:unknown,
  providers:IntegrationProviders={},branches?:BranchScopes):Promise<IntegrationResult> {
  function manager() {
    const session=authenticate(store,auth)
    allow(session.actor.role==='manager')
    return session
  }
  const {actor,academy,hash}=store.transaction(manager,false)
  throttle(store,'connections/'+client+'/'+actor.id,120,5)
  check(object(payload) && typeof payload.action==='string')
  const input=payload
  function exact(...keys:string[]) {
    check(Object.keys(input).length===keys.length+1 && keys.every(k=>Object.hasOwn(input,k)))
  }
  function validateMonth(value:unknown):asserts value is string {
    check(typeof value==='string' && !!parseDate(value+'-01'))
  }
  function recheck(revision?:number) {
    const session=manager()
    allow(session.hash===hash && session.actor.id===actor.id)
    if (revision!==undefined) current(session.academy.revision===revision)
    return session
  }
  function ticket(intent:Intent) {
    const items=previews.get(store)??new Map<string,Pending>()
    if (items.size>=8192) retryLater()
    const key=randomBytes(24).toString('base64url')
    items.set(key,{intent,session:hash,expires:Date.now()+600000})
    previews.set(store,items)
    setTimeout(()=>items.delete(key),600000).unref()
    return key
  }
  function consume() {
    const key=input.ticket, items=previews.get(store)
    check(typeof key==='string' && /^[a-zA-Z0-9_-]{32}$/.test(key))
    const pending=items?.get(key)
    if (!pending || pending.session!==hash || pending.expires<=Date.now()) throw failure('PREVIEW_EXPIRED')
    items!.delete(key)
    return pending.intent
  }
  function done(action:'link'|'unlink'|'finance'|'explain'|'release',target:string):IntegrationResult {
    store.audit(actor.id,'connections.'+action,'connections',target)
    return {kind:'done',action,at:new Date().toISOString()}
  }
  function saved(action:'meeting'|'repair'|'schedule',count:number):IntegrationResult {
    store.audit(actor.id,'connections.'+action,'lessons')
    return {kind:'saved',action,count,...sessionState(manager(),branches)}
  }
  const link=sheet(store)
  const zoom=()=>available(providers.zoom)
  function sheets(file:string) {
    const provider=available(providers.sheets)
    if (!file || !provider.allowed(file)) throw failure('SHEET_NOT_ALLOWED')
    return provider
  }
  function sameSheet(expected:SheetLink) {
    const live=sheet(store)
    current(live.version===expected.version && live.file===expected.file)
  }
  function ensureAvailable(month:string) {
    if (month!==monthNow()) throw failure('SHEET_MONTH')
    if (store.db.prepare('SELECT 1 FROM integration_archives WHERE file=? AND month=?').get(link.file,month))
      throw failure('ALREADY_ARCHIVED')
  }
  function noAttempt(lessonId:string) {
    if (store.db.prepare('SELECT 1 FROM integration_zoom_attempts WHERE lesson=?').get(lessonId))
      throw failure('ZOOM_UNCERTAIN')
  }

  try {
    switch (input.action) {
      case 'status': {
        exact()
        const archives=store.db.prepare('SELECT id,month,file,title,actor,saved FROM integration_archives ORDER BY saved DESC').all().map(archived)
        return {kind:'status',zoom:!!providers.zoom,sheets:!!providers.sheets,...(link.file && {link}),archives,attempts:attempts(store)}
      }
      case 'archive': {
        exact('id')
        check(id(input.id))
        const row=store.db.prepare('SELECT * FROM integration_archives WHERE id=?').get(input.id)
        check(row)
        store.audit(actor.id,'connections.read','integration_archives',input.id)
        return {kind:'archive',archive:archived(row),rows:JSON.parse(String(row.snapshot))}
      }
      case 'link': {
        exact('file')
        const file=spreadsheetId(input.file)
        const provider=sheets(file)
        const title=await external(()=>provider.title(file))
        recheck()
        sameSheet(link)
        return {kind:'link',file,title,ticket:ticket({action:'link',file,title,version:link.version})}
      }
      case 'unlink': {
        exact()
        check(link.file)
        return {kind:'unlink',file:link.file,title:link.title,ticket:ticket({action:'unlink',...link})}
      }
      case 'finance':
      case 'schedule': {
        const finance=input.action==='finance'
        if (finance) exact()
        else { exact('revision','month'); current(input.revision===academy.revision) }
        const month=finance ? monthNow() : input.month
        validateMonth(month)
        const {file,title}=link
        const provider=sheets(file)
        const values=await external(()=>provider.read(file,finance?'Finance '+month:'Schedule'))
        recheck(finance ? undefined : academy.revision)
        sameSheet(link)
        const intent={month,link,digest:fingerprint(values),revision:academy.revision}
        if (finance) {
          current(month===monthNow())
          const rows=parseFinance(values,month)
          const exists=store.db.prepare('SELECT 1 FROM integration_archives WHERE file=? AND month=?').get(file,month)
          store.audit(actor.id,'connections.financePreview','connections',month)
          return {kind:'finance',month,rows,title,file,...(!exists && {ticket:ticket({...intent,action:'finance'})})}
        }
        const {rows,unchanged}=parseSchedule(values,academy,month)
        return {kind:'schedule',month,rows,unchanged,title,file,
          ...(rows.length>0 && {ticket:ticket({...intent,action:'schedule'})})}
      }
      case 'meeting':
      case 'release': {
        exact('lessonId','revision')
        const {lessonId}=input
        check(id(lessonId))
        current(input.revision===academy.revision)
        if (input.action==='release') {
          const row=store.db.prepare('SELECT attempt,started FROM integration_zoom_attempts WHERE lesson=?').get(lessonId)
          check(row)
          if (Number(row.started)+120000>Date.now()) throw failure('ZOOM_WAIT')
          return {kind:'release',lessonId,ticket:ticket({action:'release',lessonId,revision:academy.revision,attempt:String(row.attempt)})}
        }
        noAttempt(lessonId)
        const plan=meetingFor(academy,lessonId,zoom())
        if (plan.replace) {
          const state=await external(()=>zoom().inspect(plan.replace!,plan.host))
          recheck(academy.revision)
          noAttempt(lessonId)
          if (state!=='missing') {
            const old=academy.lessons.find(l=>l.id===lessonId)!
            if (state==='active') {
              if (linkState(old)==='missing') throw failure('LINK_UNSUPPORTED')
            } else {
              const next=proposedLink(old,state)
              if (state.meetingId!==plan.replace) throw providerError('PROVIDER_RESPONSE')
              if (next.meetingUrl!==old.meetingUrl) return {kind:'repair',lessonId,
                meetingId:state.meetingId,meetingUrl:state.meetingUrl,
                ticket:ticket({action:'repair',plan,linkDigest:fingerprint(state.meetingUrl),revision:academy.revision})}
            }
            return {kind:'active',meetingId:plan.replace}
          }
        }
        return {kind:'meeting',plan,ticket:ticket({action:'meeting',plan,revision:academy.revision})}
      }
      case 'attendance': {
        exact('month','offset','revision')
        const {month,offset}=input
        validateMonth(month)
        check(typeof offset==='number' && Number.isSafeInteger(offset) && offset>=0)
        current(academy.revision===input.revision)
        const provider=zoom()
        const lessons=onlineLessons(academy,month,false)
        check(offset===0 || offset<lessons.length)
        const page=lessons.slice(offset,offset+6)
        const reports=await Promise.all(page.map(async lesson=>{
          const meeting=zoomId(lesson)
          const host=provider.host(lesson.teacherId)
          const start=cairoInstant(lesson.date,lesson.time)
          let evidence:Evidence
          if (!meeting) evidence=linkState(lesson)==='missing'?'missingLink':'unsupported'
          else if (!host) evidence='unavailable'
          else if (start===undefined || lessons.some(other=>other.id!==lesson.id && zoomId(other)===meeting &&
            Math.abs((cairoInstant(other.date,other.time)??0)-start)<(15+Math.max(lesson.duration,other.duration))*60000))
            evidence='ambiguous'
          else {
            try { evidence=await provider.attendance(meeting,start,lesson.duration,host) }
            catch { evidence='unavailable' }
          }
          return reconcile(academy,lesson,evidence)
        }))
        recheck(academy.revision)
        const reviewed=store.db.prepare('SELECT actor,saved,explanation FROM integration_reviews WHERE id=?')
        const rows=reports.flat().map(row=>{
          if (row.finding==='consistent') return row
          const lesson=page.find(l=>l.id===row.lessonId)!
          const key=fingerprint({row,meeting:zoomId(lesson),date:lesson.date,time:lesson.time,minutes:lesson.duration})
          const old=reviewed.get(key)
          return old ? {...row,explanation:String(old.explanation),reviewer:String(old.actor),reviewedAt:String(old.saved)} :
            {...row,review:ticket({action:'explain',row,key,revision:academy.revision})}
        })
        const next=offset+page.length
        store.audit(actor.id,'connections.attendance','connections',month)
        return {kind:'attendance',month,rows,total:lessons.length,...(next<lessons.length && {next})}
      }
      case 'explain': {
        exact('ticket','explanation')
        const explanation=input.explanation
        check(typeof explanation==='string' && explanation.trim() && explanation.length<=1000 &&
          !/[\p{Cc}\p{Cf}]/u.test(explanation.replace(/\r?\n/g,'')))
        const intent=consume()
        check(intent.action==='explain')
        return store.transaction(()=>{
          recheck(intent.revision)
          const {row,key}=intent
          current(store.db.prepare('INSERT OR IGNORE INTO integration_reviews VALUES (?,?,?,?,?,?,?)')
            .run(key,row.lessonId,row.studentId,actor.id,new Date().toISOString(),JSON.stringify(row),explanation.trim()).changes===1)
          return done('explain',row.lessonId)
        })
      }
      case 'confirm': {
        exact('ticket')
        const intent=consume()
        check(intent.action!=='explain')
        if (intent.action==='link' || intent.action==='unlink') {
          const enable=intent.action==='link'
          if (enable) {
            const provider=sheets(intent.file)
            current(await external(()=>provider.title(intent.file))===intent.title)
          }
          return store.transaction(()=>{
            recheck()
            current(sheet(store).version===intent.version)
            store.db.prepare('INSERT OR REPLACE INTO integration_sheet VALUES(1,?,?,?)')
              .run(enable?intent.file:'',enable?intent.title:'',intent.version+1)
            return done(intent.action,String(intent.version+1))
          })
        }
        if (intent.action==='release') return store.transaction(()=>{
          recheck(intent.revision)
          current(store.db.prepare('DELETE FROM integration_zoom_attempts WHERE lesson=? AND attempt=? AND started<=?')
            .run(intent.lessonId,intent.attempt,Date.now()-120000).changes===1)
          return done('release',intent.lessonId)
        })
        if (intent.action==='repair') {
          const {plan,revision,linkDigest}=intent
          const provider=zoom()
          current(plan.replace && revision===academy.revision &&
            fingerprint(meetingFor(academy,plan.lessonId,provider))===fingerprint(plan))
          const result=await external(()=>provider.inspect(plan.replace!,plan.host))
          current(typeof result==='object' && result.meetingId===plan.replace && fingerprint(result.meetingUrl)===linkDigest)
          return store.transaction(()=>{
            const live=recheck(revision)
            noAttempt(plan.lessonId)
            current(fingerprint(meetingFor(live.academy,plan.lessonId,provider))===fingerprint(plan))
            const record=proposedLink(live.academy.lessons.find(l=>l.id===plan.lessonId)!,result)
            save(store,live.actor,live.academy,{revision,changes:[{collection:'lessons',record}]},branches)
            return saved('repair',1)
          })
        }
        if (intent.action==='meeting') {
          const {plan,revision}=intent
          const provider=zoom()
          const {lessonId}=plan
          current(revision===academy.revision && fingerprint(meetingFor(academy,lessonId,provider))===fingerprint(plan))
          noAttempt(lessonId)
          if (plan.replace) current(await external(()=>provider.inspect(plan.replace!,plan.host))==='missing')
          const attempt=randomUUID()
          // A crash, timeout or raced save must never trigger a blind second POST.
          store.transaction(()=>{
            const live=recheck(revision)
            noAttempt(lessonId)
            current(fingerprint(meetingFor(live.academy,lessonId,provider))===fingerprint(plan))
            store.db.prepare('INSERT INTO integration_zoom_attempts(lesson,attempt,actor,started) VALUES (?,?,?,?)')
              .run(lessonId,attempt,actor.id,Date.now())
            store.audit(actor.id,'connections.zoomRequested','lessons',lessonId)
          })
          try {
            const result=await provider.create(plan,()=>{
              const live=recheck(revision)
              current(fingerprint(meetingFor(live.academy,lessonId,provider))===fingerprint(plan))
            })
            const record=proposedLink(academy.lessons.find(l=>l.id===lessonId)!,result)
            store.db.prepare('UPDATE integration_zoom_attempts SET meeting=? WHERE attempt=?').run(record.meetingId!,attempt)
            return store.transaction(()=>{
              const live=recheck(revision)
              current(fingerprint(meetingFor(live.academy,lessonId,provider))===fingerprint(plan))
              current(store.db.prepare('DELETE FROM integration_zoom_attempts WHERE attempt=?').run(attempt).changes===1)
              save(store,live.actor,live.academy,{revision,changes:[{collection:'lessons',record}]},branches)
              return saved('meeting',1)
            })
          } catch (error) {
            if (error instanceof ZoomRejected) {
              store.transaction(()=>{
                store.db.prepare('DELETE FROM integration_zoom_attempts WHERE attempt=?').run(attempt)
                store.audit(actor.id,'connections.zoomRejected','lessons',lessonId)
              })
              throw error
            }
            store.audit(actor.id,'connections.zoomUnresolved','lessons',lessonId)
            if (error instanceof ApiError && error.status===401) throw error
            throw failure('ZOOM_UNCERTAIN')
          }
        }
        check(intent.action==='finance' || intent.action==='schedule')
        const {action,month,digest,revision}=intent
        sameSheet(intent.link)
        const provider=sheets(link.file)
        if (action==='finance') ensureAvailable(month)
        else current(revision===academy.revision)
        const values=await external(()=>provider.read(link.file,action==='finance'?'Finance '+month:'Schedule'))
        if (fingerprint(values)!==digest) throw failure('SHEET_CHANGED')
        return store.transaction(()=>{
          const live=recheck(action==='finance'?undefined:revision)
          sameSheet(intent.link)
          if (action==='finance') {
            ensureAvailable(month)
            const rows=parseFinance(values,month)
            const key=randomUUID()
            store.db.prepare('INSERT INTO integration_archives(id,month,file,title,actor,saved,snapshot) VALUES(?,?,?,?,?,?,?)')
              .run(key,month,link.file,link.title,actor.id,new Date().toISOString(),JSON.stringify(rows))
            return done('finance',key)
          }
          const {changes}=parseSchedule(values,live.academy,month)
          for (const {record} of changes) noAttempt(record.id)
          save(store,live.actor,live.academy,{revision,changes},branches)
          return saved('schedule',changes.length)
        })
      }
      default: throw new ApiError(400,'INVALID','Unknown connection action.')
    }
  } catch (e) {
    if (e instanceof SheetIssue) return {kind:'error',code:e.message,row:e.row}
    throw e
  }
}
