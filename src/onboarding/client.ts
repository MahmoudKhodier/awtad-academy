import type {Academy, Actor} from '../core/types'
import {isAcademy} from '../core/records.ts'
import type {AccountInfo, ImportInput, LoginRole, Report} from './plan'

/** Shown to the manager once. The server keeps only a digest of `secret`. */
export type Invite = {accountId:string; role:LoginRole; name:string; login:string; phone?:string; secret:string; expires:string; students:string[]}
/** What the manager saw when deciding. The server refuses the change if it is no longer true. */
export type AccountState = Pick<AccountInfo,'code'|'name'|'enabled'|'studentIds'>
export type AccountsInput =
  | {action:'list'}
  | {action:'check'; revision:number; input:ImportInput}
  | {action:'import'; revision:number; input:ImportInput}
  | {action:'create'; revision:number; role:LoginRole; name:string; login:string; personId?:string; studentIds:string[]}
  | {action:'invite'; ids:string[]}
  | {action:'invite-pending'}
  | {action:'update'; id:string; was:AccountState; name:string; login:string}
  | {action:'enable'|'disable'; id:string; was:AccountState}
  | {action:'link'|'unlink'; id:string; was:AccountState; studentId:string}
/** `appUrl` is the public address of the web app, when the server knows it. */
export type AccountList = {accounts:AccountInfo[]; self:string; appUrl?:string}
export type AccountsResult =
  | ({kind:'list'}&AccountList)
  | {kind:'report'; revision:number; report:Report}
  | ({kind:'changed'; data:Academy; actor:Actor; invites:Invite[]; report?:Report}&AccountList)
  | {kind:'error'; code:string}
export type AccountsRequest = (payload:AccountsInput)=>Promise<AccountsResult|undefined>
export type Activation = {name:string; role:LoginRole; login:string; reset:boolean}
type Call = <T>(name:string,body?:unknown,token?:string)=>Promise<T>

export function accountsFor(call:Call) {
  return async (token:string,payload:AccountsInput):Promise<AccountsResult> => {
    const result = await call<AccountsResult>('accounts',payload,token)
    if (!result || !['list','report','changed'].includes(result.kind) ||
      result.kind==='changed' && (!isAcademy(result.data) || result.actor?.role!=='manager' || !Array.isArray(result.actor.studentIds)))
      throw new Error('NETWORK')
    return result
  }
}
export function activationFor(call:Call) {
  return async (code:string) => {
    const result = await call<Activation>('activate/check',{code})
    if (typeof result?.name!=='string' || typeof result.login!=='string' || typeof result.role!=='string') throw new Error('NETWORK')
    return result
  }
}
