import { readFileSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { check } from './errors.ts'

export const gmailScope = 'https://www.googleapis.com/auth/gmail.send'
export type GoogleFetch = (url: string, options: RequestInit) => Promise<Response>
export type GoogleClient = {client_id: string, client_secret: string}
export type Credentials = GoogleClient & {sender: string, refresh_token: string}

export function privateText(path: string | undefined) {
  check(path && isAbsolute(path))
  const info = statSync(path)
  check(info.isFile() && info.size <= 32768)
  return readFileSync(path, 'utf8').trim()
}

// Only a single ASCII dot-atom mailbox can appear in a MIME header or the Gmail userId.
export function mailbox(input: unknown) {
  check(typeof input === 'string' && input.length <= 254)
  const parts = input.split('@')
  check(parts.length === 2 && parts[0].length <= 64 && parts[0].split('.').every(
    word => /^[a-zA-Z0-9!#$%&'*+/=?^_\x60{|}~-]+$/.test(word)))
  const labels = parts[1].split('.')
  check(labels.length > 1 && labels.every(
    label => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label)))
  return input
}

function secret(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{16,4096}$/.test(value)
}

export function googleClient(value: unknown): GoogleClient {
  check(value && typeof value === 'object' && 'client_id' in value && 'client_secret' in value)
  const {client_id,client_secret} = value
  check(typeof client_id === 'string' && client_id.length <= 255 &&
    /^\d+(?:-[a-zA-Z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(client_id) && secret(client_secret))
  return {client_id,client_secret}
}

export function credentials(value: unknown): Credentials {
  const client = googleClient(value)
  check(value && typeof value === 'object' && 'sender' in value && 'refresh_token' in value && secret(value.refresh_token))
  return {...client, sender: mailbox(value.sender), refresh_token: value.refresh_token}
}

async function googlePost(request: GoogleFetch, url: string, headers: Record<string,string>, body: string) {
  check(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0')
  const response = await request(url, {
    method: 'POST', headers, body, signal: AbortSignal.timeout(8000), redirect: 'error',
  })
  if (response.status !== 200 || response.redirected) {
    await response.body?.cancel()
    throw new Error('Google request declined.')
  }
  return await response.json() as unknown
}

// Gmail enforces the configured mailbox as userId. Never use "me" or a caller-provided From.
export async function sendRaw(request: GoogleFetch, sender: string, token: string, raw: string) {
  const url = 'https://gmail.googleapis.com/gmail/v1/users/' + encodeURIComponent(mailbox(sender)) + '/messages/send'
  const result = await googlePost(request, url, {
    'Content-Type':'application/json', Authorization:'Bearer ' + token,
  }, JSON.stringify({raw}))
  check(result && typeof result === 'object' && 'id' in result && typeof result.id === 'string' && result.id)
}

export async function exchange(request: GoogleFetch, client: GoogleClient,
  grant: {grant_type: 'refresh_token', refresh_token: string} |
    {grant_type: 'authorization_code', code: string, code_verifier: string, redirect_uri: string}) {
  try {
    const body = new URLSearchParams({client_id: client.client_id, client_secret: client.client_secret, ...grant})
    const result = await googlePost(request, 'https://oauth2.googleapis.com/token',
      {'Content-Type':'application/x-www-form-urlencoded'}, body.toString())
    check(result && typeof result === 'object' &&
      'token_type' in result && result.token_type === 'Bearer' &&
      'access_token' in result && secret(result.access_token) &&
      'expires_in' in result && typeof result.expires_in === 'number' && Number.isSafeInteger(result.expires_in) &&
      result.expires_in > 0 && 'scope' in result && result.scope === gmailScope)
    return {access: result.access_token, seconds: result.expires_in,
      refresh: 'refresh_token' in result && secret(result.refresh_token) ? result.refresh_token : undefined}
  } catch {
    throw new Error('Google authorization unavailable.')
  }
}
