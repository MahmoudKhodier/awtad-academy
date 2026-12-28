import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { check } from '../../server/errors.ts'
import { credentials, exchange, gmailScope, googleClient, mailbox,
  type Credentials, type GoogleClient, type GoogleFetch } from '../../server/gmailOAuth.ts'

export const consentPort = 53682
const host = '127.0.0.1'
const callbackPath = '/oauth2callback'
const random = () => randomBytes(32).toString('base64url')

export function webClient(value: unknown) {
  check(value && typeof value === 'object' && 'web' in value)
  const {web} = value
  check(web && typeof web === 'object' && 'redirect_uris' in web && Array.isArray(web.redirect_uris) &&
    web.redirect_uris.includes('http://' + host + ':' + consentPort + callbackPath))
  return googleClient(web)
}

export async function listenForConsent(client: GoogleClient, sender: string, save: (value: Credentials) => void,
  request: GoogleFetch, port = consentPort) {
  mailbox(sender)
  const state = random()
  const verifier = random()
  const done = Promise.withResolvers<boolean>()
  let closed = false
  let started = false
  let consumed = false
  let outcome: boolean | undefined
  const server = createServer({requestTimeout:10000,headersTimeout:5000}, async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
    res.setHeader('Content-Type','text/plain; charset=utf-8')
    res.setHeader('Connection','close')
    if (closed || req.method !== 'GET' || req.headers.host !== address || !req.url?.startsWith('/')) {
      res.writeHead(400).end('Invalid request.')
      return
    }
    if (req.url === '/start' && !started) {
      started = true
      const params = new URLSearchParams({
        client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: gmailScope,
        access_type:'offline', prompt:'select_account consent', state, code_challenge_method:'S256',
        code_challenge:createHash('sha256').update(verifier).digest('base64url'),
      })
      res.writeHead(303, {Location:'https://accounts.google.com/o/oauth2/v2/auth?' + params}).end()
      return
    }
    if (req.url === '/result' && outcome !== undefined) {
      res.end(outcome ? 'Authorization saved. Close this tab.' : 'Authorization failed. Close this tab and retry.')
      done.resolve(outcome)
      return
    }
    const url = URL.parse(req.url,origin)
    const params = url?.searchParams
    if (!started || consumed || url?.origin !== origin || url.pathname !== callbackPath ||
        params?.getAll('state').length !== 1 || params.get('state') !== state) {
      res.writeHead(400).end('Invalid callback.')
      return
    }
    consumed = true
    try {
      const code = params.get('code')
      check(!params.has('error') && params.getAll('code').length === 1 && code && /^[!-~]{1,4096}$/.test(code))
      const token = await exchange(request, client, {
        grant_type:'authorization_code', code, code_verifier:verifier, redirect_uri:redirect,
      })
      check(!closed)
      save(credentials({...client, sender, refresh_token:token.refresh}))
      outcome = true
    } catch {
      outcome = false
    }
    // Clear the authorization code from the address bar. No request logging or third-party assets.
    res.writeHead(303,{Location:'/result'}).end()
  })
  server.listen(port,host)
  await once(server,'listening')
  const bound = server.address()
  check(bound && typeof bound === 'object')
  const address = host + ':' + bound.port
  const origin = 'http://' + address
  const redirect = origin + callbackPath
  const timeout = setTimeout(() => done.resolve(outcome ?? false),300000)
  const finished = done.promise.finally(() => {
    closed = true
    clearTimeout(timeout)
    server.close()
  })
  return {start: origin + '/start', finished, cancel: () => done.resolve(false)}
}

// Simulate only the browser's local requests. Never follow a redirect to Google.
export async function simulate() {
  let saved = false
  const session = await listenForConsent(
    {client_id:'123-synthetic.apps.googleusercontent.com',client_secret:'synthetic-client-only'},
    'sender@example.test', () => { saved = true },
    async () => Response.json({access_token:'synthetic-access-only',refresh_token:'synthetic-refresh-only',
      expires_in:3600,token_type:'Bearer',scope:gmailScope}), 0)
  try {
    const options = {redirect:'manual', signal:AbortSignal.timeout(5000)} as const
    const start = await fetch(session.start,options)
    const params = new URL(start.headers.get('location')!).searchParams
    const callback = new URL(callbackPath,session.start)
    callback.searchParams.set('state',params.get('state')!)
    callback.searchParams.set('code','synthetic-code')
    const result = await fetch(callback,options)
    check(result.status === 303)
    await fetch(new URL('/result',session.start),options)
    check(await session.finished && saved)
  } finally {
    session.cancel()
  }
}
