import type {Academy,Actor,Role,Mutation,Registration} from './types'
import {openingsFor} from '../catalog/openingsClient'
import {guardianFor} from '../guardians/client'
import {pushFor} from '../push/client'
import {integrationFor} from '../integrations/client'
import {insightsFor} from '../insights/client'
import {accountsFor,activationFor} from '../onboarding/client'
import {isAcademy,StaleData} from './records'
export type ResponseData={data:Academy;actor:Actor}
export type LoginResponse=ResponseData&{token:string}
export interface LoginFields {role:Role;code:string;password:string;email?:string;otp?:string}
export const baseUrl=(process.env.EXPO_PUBLIC_AWTAD_API||'').trim().replace(/\/+$/,'')
export const demo=!baseUrl
function endpoint(value:string){
 const url=new URL(value)
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||
    (url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname))))throw new Error('CONFIG')
 return url.origin
}
export function apiFor(origin:string){
 async function call<T>(name:string,body?:unknown,token?:string):Promise<T>{
   const ctrl=new AbortController()
   const timer=setTimeout(()=>ctrl.abort(),name.startsWith('library/')||name==='integrations'||name==='accounts'?120000:25000)
   try{
    const response=await fetch(endpoint(origin)+'/api/'+name,{
      method:body===undefined?'GET':'POST',redirect:'error',credentials:'omit',
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:body===undefined?undefined:JSON.stringify(body), signal:ctrl.signal
    })
    if(response.status===401)throw new Error('UNAUTHORIZED')
    // State is required for any signed-in account. A denied read means the
    // session is no longer usable, including with servers returning a plain 403.
    if(response.status===403&&name==='state')throw new Error('ACCESS_REVOKED')
    if(response.status===409)throw new StaleData()
    const result=await response.json()
    if(!response.ok)throw new Error(result.code||'NETWORK')
    if(['login','state','save','library/save','email/verify','google/verify','activate'].includes(name)&&(!isAcademy(result.data)||!result.actor?.role||!Array.isArray(result.actor?.studentIds)))throw new Error('NETWORK')
    if(['login','email/verify','google/verify','activate'].includes(name)&&(!result.token||typeof result.token!=='string'))throw new Error('NETWORK')
    return result as T
   }finally{clearTimeout(timer)}
 }
 return {
   openings:openingsFor(call),
   guardian:guardianFor(call),
   integration:integrationFor(call),
   push:pushFor(call),
   insights:insightsFor(call),
   accounts:accountsFor(call),
   checkActivation:activationFor(call),
   activate:(code:string,password:string)=>call<LoginResponse>('activate',{code,password}),
   health:()=>call<{ok:boolean;emailLogin?:boolean;googleLogin?:boolean}>('health'),
   googleChallenge:(code:string)=>call<{clientId:string;nonce:string;challenge:string}>('google/challenge',{code}),
   googleVerify:(challenge:string,credential:string)=>call<LoginResponse>('google/verify',{challenge,credential}),
   login:(fields:LoginFields)=>fields.email
    ? call<LoginResponse>('email/verify',{email:fields.email,code:fields.code,otp:fields.otp})
    : call<LoginResponse>('login',{role:fields.role,code:fields.code,password:fields.password}),
   requestEmail:(email:string,code:string)=>call<{ok:boolean}>('email/request',{email,code}),
   state:(token:string)=>call<ResponseData>('state',undefined,token),
   save:(token:string,revision:number,changes:Mutation[],expectedBranch?:string|null)=>call<ResponseData>('save',{revision,changes,expectedBranch},token),
   saveMaterial:(token:string,revision:number,changes:Mutation[],attachment:string,expectedBranch?:string|null)=>
    call<ResponseData>('library/save',{request:{revision,changes,expectedBranch},attachment},token),
   readMaterial:(token:string,entryId:string,fileKey:string)=>call<{attachment:string}>('library/read',{entryId,fileKey},token),
   register:(registration:Registration)=>call<{id:string}>('register',{registration}),
   logout:(token:string)=>call<{ok:boolean}>('logout',{},token)
 }
}
export const api=apiFor(baseUrl)
