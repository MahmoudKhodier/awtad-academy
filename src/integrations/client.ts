import type {Academy, Actor, Attendance, Lesson} from '../core/types'
import {isAcademy} from '../core/records'

export type SheetLink = {file:string; title:string; version:number}
export type FinanceLine = {
  date:string; reference:string; direction:'income'|'expense'; currency:'EGP'|'USD'
  amountMinor:string; description:string
}
export type Archive = {id:string; month:string; file:string; title:string; actor:string; saved:string}
export type ScheduleLine = {
  lesson:Pick<Lesson,'id'|'title'|'titleEn'|'date'|'time'|'duration'|'teacherId'|'studentIds'|'activity'>
  previous?: Pick<Lesson,'date'|'time'|'duration'|'title'|'titleEn'>
}
export type Finding = 'consistent'|'missingLink'|'unsupported'|'noReport'|'ambiguous'|'unverified'|
  'missingRecord'|'conflict'|'noMatch'|'unavailable'
export type Reconciliation = {
  lessonId:string; studentId:string; finding:Finding; attendance?:Attendance; joined?:boolean
  explanation?:string; reviewer?:string; reviewedAt?:string; review?:string
}
export type MeetingPlan = {
  lessonId:string; host:string; topic:string; date:string; time:string; duration:number; replace?:string
}
export type IntegrationInput =
  | {action:'status'}
  | {action:'meeting'|'release'; revision:number; lessonId:string}
  | {action:'attendance'; revision:number; month:string; offset:number}
  | {action:'explain'; ticket:string; explanation:string}
  | {action:'link'; file:string}
  | {action:'unlink'|'finance'}
  | {action:'schedule'; revision:number; month:string}
  | {action:'archive'; id:string}
  | {action:'confirm'; ticket:string}
export type IntegrationStatus = {
  kind:'status'; zoom:boolean; sheets:boolean; link?:SheetLink; archives:Archive[]
  attempts:{lessonId:string; started:string; meeting?:string}[]
}
export type Preview =
  | {kind:'meeting'; ticket:string; plan:MeetingPlan}
  | {kind:'release'; ticket:string; lessonId:string}
  | {kind:'repair'; ticket:string; lessonId:string; meetingId:string; meetingUrl:string}
  | {kind:'link'|'unlink'; ticket:string; file:string; title:string}
  | {kind:'finance'; ticket?:string; month:string; rows:FinanceLine[]; title:string; file:string}
  | {kind:'schedule'; ticket?:string; month:string; rows:ScheduleLine[]; unchanged:number; title:string; file:string}
export type IntegrationResult = IntegrationStatus | Preview
  | {kind:'saved'; data:Academy; actor:Actor; count:number; action:'meeting'|'repair'|'schedule'}
  | {kind:'done'; action:'link'|'unlink'|'explain'|'finance'|'release'; at:string}
  | {kind:'active'; meetingId:string}
  | {kind:'attendance'; month:string; rows:Reconciliation[]; next?:number; total:number}
  | {kind:'archive'; archive:Archive; rows:FinanceLine[]}
  | {kind:'error'; code:string; row?:number}
export type IntegrationRequest = (payload:IntegrationInput)=>Promise<IntegrationResult|undefined>
type Call = <T>(name:string,body?:unknown,token?:string)=>Promise<T>

export function integrationFor(call:Call) {
  return async (token:string, payload:IntegrationInput):Promise<IntegrationResult>=>{
    const result = await call<IntegrationResult>('integrations',payload,token)
    if (!result || typeof result.kind!=='string' ||
      (result.kind==='saved' && (!isAcademy(result.data) || result.actor?.role!=='manager' ||
        !Array.isArray(result.actor.studentIds)))) throw new Error('NETWORK')
    return result
  }
}
