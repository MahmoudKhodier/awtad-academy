import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {exportPKCS8,generateKeyPair,jwtVerify} from 'jose'
import {configuredIntegrations} from './integrationsProviders.ts'
import {plusDays,today} from '../src/core/time.ts'
import {cairoInstant} from '../src/requests/cairo.ts'

const account=randomUUID(),client=randomUUID(),secret=randomUUID()
const host='test.teacher@example.invalid'
const zoomConfig={AWTAD_ZOOM_ENABLED:'1',AWTAD_ZOOM_ACCOUNT_ID:account,AWTAD_ZOOM_CLIENT_ID:client,
  AWTAD_ZOOM_CLIENT_SECRET:secret,AWTAD_ZOOM_HOSTS:JSON.stringify({t1:host})}
const meeting='12345678901'
const joinUrl='https://example.zoom.us/j/'+meeting+'?pwd=synthetic'
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status})
const start=cairoInstant(plusDays(today(),5),'15:00')!

test('Zoom uses server account credentials, fixed endpoints and a Cairo scheduled meeting without personal details',async()=>{
  const requests:{url:URL;init:RequestInit}[]=[]
  const access=randomUUID()
  const {zoom}=configuredIntegrations(zoomConfig,async(url,init)=>{
    requests.push({url:new URL(url),init})
    if (requests.length===1) return json({access_token:access,expires_in:3600})
    if (requests.length===2) return json({id:Number(meeting),join_url:joinUrl,start_url:'hidden',password:'hidden'})
    if (requests.length===3) return json({id:Number(meeting),status:'waiting',host_email:host})
    if (requests.length===4) return json({code:3001},404)
    return json({code:401,message:'sensitive details'},403)
  })
  assert.ok(zoom)
  assert.equal(zoom.host('t1'),host)
  assert.equal(zoom.host('unknown'),undefined)
  const plan={host,date:plusDays(today(),5),time:'15:00',duration:45,lessonId:'private-id',topic:'Class'}
  assert.deepEqual(await zoom.create(plan),{meetingId:meeting,meetingUrl:joinUrl})
  assert.equal(await zoom.inspect(meeting,host),'active')
  assert.equal(await zoom.inspect(meeting,host),'missing')
  await assert.rejects(zoom.inspect(meeting,host),{code:'PROVIDER_ACCESS',message:'Check provider access and try again.'})
  const [oauth,create]=requests
  assert.equal(requests.length,5)
  for (const item of requests) assert.equal(item.init.redirect,'error')
  assert.equal(oauth.url.origin+oauth.url.pathname,'https://zoom.us/oauth/token')
  assert.equal(oauth.url.searchParams.get('grant_type'),'account_credentials')
  assert.equal(oauth.url.searchParams.get('account_id'),account)
  assert.equal(new Headers(oauth.init.headers).get('Authorization'),'Basic '+Buffer.from(client+':'+secret).toString('base64'))
  assert.equal(create.url.href,'https://api.zoom.us/v2/users/'+encodeURIComponent(host)+'/meetings')
  assert.equal(new Headers(create.init.headers).get('Authorization'),'Bearer '+access)
  assert.equal(create.init.method,'POST')
  assert.deepEqual(JSON.parse(String(create.init.body)),{topic:'Class',type:2,
    start_time:new Date(start).toISOString().replace('.000Z','Z'),duration:45,timezone:'UTC',
    settings:{waiting_room:true,join_before_host:false,use_pmi:false}})
})

test('Zoom occurrences use the correct UUID, support pagination, reject ambiguous times and omit names',async()=>{
  const urls:URL[]=[]
  const date=new Date(start).toISOString()
  const occurrence={uuid:'/example//uuid==',start_time:date}
  let list=[occurrence]
  const {zoom}=configuredIntegrations(zoomConfig,async(url)=>{
    const request=new URL(url)
    urls.push(request)
    if (request.hostname==='zoom.us') return json({access_token:randomUUID(),expires_in:3600})
    if (request.pathname.endsWith('/instances')) return json({meetings:list})
    if (!request.pathname.endsWith('/participants')) return json({uuid:occurrence.uuid,id:meeting,user_email:host})
    if (request.searchParams.has('next_page_token')) return json({participants:[{name:'hidden'}]})
    return json({participants:[{user_email:'member@example.invalid',name:'hidden'}],next_page_token:'next token'})
  })
  assert.ok(zoom)
  assert.deepEqual(await zoom.attendance(meeting,start,30,host),{emails:['member@example.invalid'],unidentified:true})
  assert.equal(urls[1].pathname,'/v2/past_meetings/'+meeting+'/instances')
  assert.equal(urls[3].pathname,'/v2/report/meetings/'+encodeURIComponent(encodeURIComponent(occurrence.uuid))+'/participants')
  assert.equal(urls[4].searchParams.get('next_page_token'),'next token')
  await assert.rejects(zoom.attendance(meeting,start,30,'wrong@example.invalid'),{code:'HOST_MISMATCH'})
  assert.equal(urls.filter(url=>url.pathname.endsWith('/participants')).length,2)
  list=[occurrence,occurrence]
  assert.equal(await zoom.attendance(meeting,start,30,host),'ambiguous')
  list=[]
  assert.equal(await zoom.attendance(meeting,start,30,host),'noReport')
  assert.equal(urls.length,9)
})

test('Sheets signs a short-lived readonly service grant, reads formulas from whole tabs and cannot follow arbitrary file URLs',async()=>{
  const {privateKey,publicKey}=await generateKeyPair('RS256',{extractable:true})
  const file='allowlisted_synthetic_file'
  const email='test@synthetic.iam.gserviceaccount.com'
  const access=randomUUID()
  const requests:{url:URL;init:RequestInit}[]=[]
  const {sheets}=configuredIntegrations({AWTAD_SHEETS_ENABLED:'1',AWTAD_SHEETS_IDS:file,AWTAD_SHEETS_CLIENT_EMAIL:email,
    AWTAD_SHEETS_PRIVATE_KEY:(await exportPKCS8(privateKey)).replace(/\n/g,'\\n')},async(url,init)=>{
    requests.push({url:new URL(url),init})
    if (requests.length===1) return json({access_token:access,expires_in:3600})
    if (requests.length===2) return json({spreadsheetId:file,properties:{title:'Synthetic'}})
    return json({values:[['header'],['=formula']]})
  })
  assert.ok(sheets)
  assert.equal(sheets.allowed(file),true)
  assert.equal(sheets.allowed('other'),false)
  await assert.rejects(sheets.title('other'))
  await assert.rejects(sheets.read(file,'../Other'))
  assert.equal(await sheets.title(file),'Synthetic')
  assert.deepEqual(await sheets.read(file,'Finance 2027-01'),[['header'],['=formula']])
  assert.equal(requests.length,3)
  const [oauth,metadata,values]=requests
  assert.equal(oauth.url.href,'https://oauth2.googleapis.com/token')
  const params=new URLSearchParams(String(oauth.init.body))
  assert.equal(params.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer')
  const {payload}=await jwtVerify(params.get('assertion')!,publicKey,{audience:oauth.url.href,issuer:email,algorithms:['RS256']})
  assert.equal(payload.scope,'https://www.googleapis.com/auth/spreadsheets.readonly')
  assert.ok(payload.exp && payload.iat && payload.exp-payload.iat<=3600)
  assert.equal(metadata.url.hostname,'sheets.googleapis.com')
  assert.equal(values.url.searchParams.get('valueRenderOption'),'FORMULA')
  assert.equal(decodeURIComponent(values.url.pathname),"/v4/spreadsheets/"+file+"/values/'Finance 2027-01'")
  assert.equal(new Headers(values.init.headers).get('Authorization'),'Bearer '+access)
  for (const request of requests) assert.equal(request.init.redirect,'error')
})

test('misconfiguration is explicit and provider transport errors are redacted',async()=>{
  assert.throws(()=>configuredIntegrations({AWTAD_ZOOM_ENABLED:'1'}),{code:'INVALID'})
  assert.throws(()=>configuredIntegrations({AWTAD_SHEETS_ENABLED:'1'}),{code:'INVALID'})
  const {zoom}=configuredIntegrations(zoomConfig,async()=>{throw new Error('secret provider response')})
  await assert.rejects(zoom!.inspect(meeting,host),{code:'PROVIDER_UNAVAILABLE',message:'Check provider access and try again.'})
})
