import {importPKCS8, SignJWT} from 'jose'
import type {MeetingPlan} from '../src/integrations/client.ts'
import {meetingNumber, type Evidence} from '../src/integrations/model.ts'
import {cairoInstant} from '../src/requests/cairo.ts'
import {ApiError, check} from './errors.ts'
import {email, id, object} from './validation.ts'

export type ZoomMeeting = {meetingId:string; meetingUrl:string}
export interface ZoomProvider {
  host(teacherId:string):string|undefined
  inspect(meeting:string, host:string):Promise<'active'|'missing'|ZoomMeeting>
  create(plan:MeetingPlan,beforePost?:()=>void):Promise<ZoomMeeting>
  attendance(meeting:string, start:number, minutes:number, host:string):Promise<Evidence>
}
export interface SheetsProvider {
  allowed(file:string):boolean
  title(file:string):Promise<string>
  read(file:string, tab:string):Promise<unknown[][]>
}
export type IntegrationProviders = {zoom?:ZoomProvider; sheets?:SheetsProvider}

export function providerError(code='PROVIDER_UNAVAILABLE') {
  return new ApiError(502,code,'Check provider access and try again.')
}

// A failure before the meeting POST (or an explicit HTTP rejection) is safe
// to retry. Only the provider can distinguish it from an uncertain outcome.
export class ZoomRejected extends ApiError {
  constructor(cause:unknown) {
    const error=cause instanceof ApiError ? cause : providerError()
    super(error.status,error.code,error.message)
  }
}
type Transport = (url:string,init:RequestInit)=>Promise<Response>
const maxBytes=2*1024*1024

// All URLs are built below from fixed origins. Never forward a provider's body,
// authorization headers, host start links or signing errors to the app/logs.
async function request(send:Transport,url:string,init:RequestInit,zoomLookup=false) {
  try {
    const response=await send(url,{...init,redirect:'error',signal:AbortSignal.timeout(10000)})
    if (!response.body || Number(response.headers.get('content-length'))>maxBytes) {
      await response.body?.cancel()
      throw providerError('PROVIDER_RESPONSE')
    }
    const reader=response.body.getReader()
    const chunks:Uint8Array[]=[]
    let size=0
    for (;;) {
      const part=await reader.read()
      if (part.done) break
      size+=part.value.length
      if (size>maxBytes) { await reader.cancel(); throw providerError('PROVIDER_RESPONSE') }
      chunks.push(part.value)
    }
    const value:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!response.ok) {
      if (zoomLookup && response.status===404 && object(value) && value.code===3001)
        throw providerError('MEETING_MISSING')
      if (response.status===429) throw providerError('RATE_LIMIT')
      if ([400,401,403,404].includes(response.status)) throw providerError('PROVIDER_ACCESS')
      throw providerError()
    }
    if (!object(value)) throw providerError('PROVIDER_RESPONSE')
    return value
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw providerError()
  }
}

function bearer(issue:()=>Promise<Record<string,unknown>>) {
  let cached:{value:string; until:number}|undefined
  let pending:Promise<string>|undefined
  return async function token() {
    if (cached && cached.until>Date.now()) return cached.value
    if (!pending) pending=issue().then(data=>{
      const value=data.access_token
      if (typeof value!=='string' || !value || /\s/.test(value)) throw providerError('PROVIDER_ACCESS')
      const ttl=typeof data.expires_in==='number' ? Math.min(3600,data.expires_in) : 0
      cached={value,until:Date.now()+(ttl-60)*1000}
      return value
    }).catch(error=>{throw error instanceof ApiError ? error : providerError('PROVIDER_ACCESS')})
      .finally(()=>{pending=undefined})
    return pending
  }
}

const zoomApi='https://api.zoom.us/v2'
function zoomProvider(hosts:Map<string,string>, account:string, client:string, secret:string, send:Transport):ZoomProvider {
  const token=bearer(()=>request(send,'https://zoom.us/oauth/token?'+
    new URLSearchParams({grant_type:'account_credentials',account_id:account}),{
      method:'POST',headers:{Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),
        'Content-Type':'application/x-www-form-urlencoded'},
    }))
  const get=async (path:string)=>request(send,zoomApi+path,{headers:{Authorization:'Bearer '+await token()}},true)
  return {
    host:teacherId=>hosts.get(teacherId),
    async inspect(meeting,host) {
      check(meetingNumber(meeting))
      try {
        const info=await get('/meetings/'+meeting)
        if (String(info.id)!==meeting || typeof info.host_email!=='string' ||
          info.host_email.toLowerCase()!==host.toLowerCase()) throw providerError('HOST_MISMATCH')
        if (info.status!=='waiting' && info.status!=='started') throw providerError('PROVIDER_RESPONSE')
        return typeof info.join_url==='string' ? {meetingId:meeting,meetingUrl:info.join_url} : 'active'
      } catch (e) {
        if (e instanceof ApiError && e.code==='MEETING_MISSING') return 'missing'
        throw e
      }
    },
    async create(plan,beforePost) {
      const start=cairoInstant(plan.date,plan.time)
      check(start!==undefined && start>Date.now())
      let authorization:string
      try {
        authorization='Bearer '+await token()
        beforePost?.()
      } catch (error) { throw new ZoomRejected(error) }
      const meeting=await request(send,zoomApi+'/users/'+encodeURIComponent(plan.host)+'/meetings',{
        method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},
        body:JSON.stringify({topic:plan.topic,type:2,start_time:new Date(start).toISOString().replace('.000Z','Z'),
          duration:plan.duration,timezone:'UTC',settings:{waiting_room:true,join_before_host:false,use_pmi:false}}),
      }).catch(error=>{
        if (error instanceof ApiError && ['PROVIDER_ACCESS','RATE_LIMIT'].includes(error.code)) throw new ZoomRejected(error)
        throw error
      })
      if (typeof meeting.join_url!=='string' || !meetingNumber(String(meeting.id))) throw providerError('PROVIDER_RESPONSE')
      return {meetingId:String(meeting.id),meetingUrl:meeting.join_url}
    },
    async attendance(meeting,start,minutes,host) {
      check(meetingNumber(meeting))
      try {
        // A recurring ID alone can resolve to the latest occurrence, even in a
        // different month. Only query a single unambiguous occurrence UUID.
        const list=await get('/past_meetings/'+meeting+'/instances')
        if (!Array.isArray(list.meetings)) throw providerError('PROVIDER_RESPONSE')
        const eligible=list.meetings.filter(item=>{
          if (!object(item) || typeof item.start_time!=='string' ||
            !Number.isFinite(Date.parse(item.start_time))) throw providerError('PROVIDER_RESPONSE')
          const delta=(Date.parse(item.start_time)-start)/60000
          return delta>=-15 && delta<minutes
        })
        if (eligible.length!==1) return eligible.length ? 'ambiguous' : 'noReport'
        const uuid:unknown=eligible[0].uuid
        if (typeof uuid!=='string' || !/^[a-zA-Z0-9+/=_-]{8,128}$/.test(uuid)) throw providerError('PROVIDER_RESPONSE')
        const encoded=encodeURIComponent(uuid)
        const key=uuid.startsWith('/') || uuid.includes('//') ? encodeURIComponent(encoded) : encoded
        const report=await get('/report/meetings/'+key)
        const owner=report.user_email??report.host_email
        if (report.uuid!==uuid || String(report.id)!==meeting || typeof owner!=='string' ||
          owner.toLowerCase()!==host.toLowerCase()) throw providerError('HOST_MISMATCH')
        const emails:string[]=[]
        let unidentified=false,next=''
        for (let page=0;page<10;page++) {
          const query=new URLSearchParams({page_size:'300'})
          if (next) query.set('next_page_token',next)
          const data=await get('/report/meetings/'+key+'/participants?'+query)
          if (!Array.isArray(data.participants) || data.participants.length>300 ||
            (data.next_page_token!==undefined && typeof data.next_page_token!=='string')) throw providerError('PROVIDER_RESPONSE')
          for (const participant of data.participants) {
            if (!object(participant)) throw providerError('PROVIDER_RESPONSE')
            if (!email(participant.user_email)) unidentified=true
            else if (participant.user_email.toLowerCase()!==host.toLowerCase()) emails.push(participant.user_email)
          }
          next=String(data.next_page_token??'')
          if (!next) return emails.length || unidentified || data.participants.length ? {emails,unidentified} : 'noReport'
        }
        throw providerError('PROVIDER_RESPONSE')
      } catch (e) {
        if (e instanceof ApiError && e.code==='MEETING_MISSING') return 'noReport'
        throw e
      }
    },
  }
}

const sheetsApi='https://sheets.googleapis.com/v4/spreadsheets/'
const audience='https://oauth2.googleapis.com/token'
export const fileId=(value:string)=>/^[a-zA-Z0-9_-]{20,128}$/.test(value)
function sheetsProvider(files:Set<string>,account:string,pem:string,send:Transport):SheetsProvider {
  const token=bearer(async()=>{
    const key=await importPKCS8(pem,'RS256')
    const assertion=await new SignJWT({scope:'https://www.googleapis.com/auth/spreadsheets.readonly'})
      .setProtectedHeader({alg:'RS256',typ:'JWT'}).setIssuer(account).setAudience(audience)
      .setIssuedAt().setExpirationTime('1h').sign(key)
    return request(send,audience,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}).toString()})
  })
  const get=async(file:string,suffix:string)=>{
    check(files.has(file))
    return request(send,sheetsApi+file+suffix,{headers:{Authorization:'Bearer '+await token()}})
  }
  return {
    allowed:file=>files.has(file),
    async title(file) {
      const data=await get(file,'?fields=spreadsheetId,properties(title)')
      if (data.spreadsheetId!==file || !object(data.properties) || typeof data.properties.title!=='string' ||
        !data.properties.title.trim() || data.properties.title.length>200 || /[\p{Cc}\p{Cf}]/u.test(data.properties.title))
        throw providerError('PROVIDER_RESPONSE')
      return data.properties.title
    },
    async read(file,tab) {
      check(/^(?:Finance \d{4}-\d\d|Schedule)$/.test(tab))
      // Read the entire quoted tab, including unexpected extra columns. FORMULA
      // exposes formulas for rejection instead of trusting their rendered values.
      const values=await get(file,'/values/'+encodeURIComponent("'"+tab+"'")+'?majorDimension=ROWS&valueRenderOption=FORMULA')
      if (!Array.isArray(values.values) || !values.values.every(Array.isArray)) throw providerError('SHEET_HEADER')
      return values.values
    },
  }
}

export function configuredIntegrations(config:NodeJS.ProcessEnv, send:Transport=fetch):IntegrationProviders {
  const providers:IntegrationProviders={}
  if (config.AWTAD_ZOOM_ENABLED==='1') {
    const {AWTAD_ZOOM_ACCOUNT_ID:account,AWTAD_ZOOM_CLIENT_ID:client,AWTAD_ZOOM_CLIENT_SECRET:secret}=config
    let hosts:unknown
    try { hosts=JSON.parse(config.AWTAD_ZOOM_HOSTS??'') } catch { hosts=null }
    check(account && client && secret && !/[\s:]/.test(account+client+secret) && object(hosts) &&
      Object.keys(hosts).length && Object.entries(hosts).every(([key,host])=>id(key) && email(host)),
      'Configure Zoom account credentials and teacher host mapping.')
    providers.zoom=zoomProvider(new Map(Object.entries(hosts as Record<string,string>)),account,client,secret,send)
  }
  if (config.AWTAD_SHEETS_ENABLED==='1') {
    const account=config.AWTAD_SHEETS_CLIENT_EMAIL
    const key=config.AWTAD_SHEETS_PRIVATE_KEY?.replace(/\\n/g,'\n').trim()
    const files=config.AWTAD_SHEETS_IDS?.split(',').map(value=>value.trim())
    check(email(account) && account.endsWith('.gserviceaccount.com') &&
      key && key.startsWith('-----BEGIN PRIVATE KEY-----') && key.endsWith('-----END PRIVATE KEY-----') &&
      files?.length && files.every(fileId),'Configure a Google service account and spreadsheet allowlist.')
    providers.sheets=sheetsProvider(new Set(files),account,key,send)
  }
  return providers
}
