import { createHash, randomUUID } from 'node:crypto'
import { configuredMailer } from './email.ts'
import { ApiError, check } from './errors.ts'
import { credentials, exchange, mailbox, privateText, sendRaw, type Credentials, type GoogleFetch } from './gmailOAuth.ts'
import type { PushMailer } from './pushProviders.ts'

const titles = {
  login: ['تسجيل الدخول', 'Sign in'],
  signup: ['تأكيد التسجيل', 'Confirm registration'],
  sibling: ['ربط طالب آخر', 'Link another student'],
  'change-current': ['الموافقة على تغيير البريد الحالي', 'Approve changing your current email'],
  'change-new': ['تأكيد البريد الجديد', 'Verify your new email'],
} as const

type Code = {to: string, otp: string, expiresInSeconds: number, purpose?: keyof typeof titles}
export type Mail = {mailer?: (delivery: Code) => Promise<void>, reminder?: PushMailer}

function codeMessage({to, otp, expiresInSeconds, purpose = 'login'}: Code) {
  check(Object.hasOwn(titles,purpose) && typeof otp === 'string' && /^\d{6}$/.test(otp) &&
    Number.isSafeInteger(expiresInSeconds) && expiresInSeconds > 0 && expiresInSeconds <= 86400)
  const [ar,en] = titles[purpose]
  return {to, subject: 'أوتاد | ' + ar + ' · ' + en, text: [
    'أكاديمية أوتاد', ar, 'رمز التحقق', otp,
    'مدة صلاحية الرمز بالثواني من وقت الطلب ' + expiresInSeconds,
    'لا تشارك الرمز مع أحد. إذا لم تطلبه فتجاهل الرسالة.', '',
    'Awtad Academy', en, 'Verification code', otp,
    'Valid for ' + expiresInSeconds + ' seconds from the request.',
    'Never share this code. If you did not request it, ignore this message.',
  ].join('\r\n')}
}

// Fold between RFC 2047 encoded words, never inside a UTF-8 character.
function subjectLine(subject: string) {
  check(typeof subject === 'string' && subject.length <= 200 && subject.trim() &&
    !/[\x00-\x1f\x7f\u2028\u2029]/.test(subject))
  const words: string[] = []
  let part = ''
  for (const char of subject) {
    if (Buffer.byteLength(part + char) > 42) {
      words.push(part)
      part = ''
    }
    part += char
  }
  return [...words,part].map(word => '=?UTF-8?B?' + Buffer.from(word).toString('base64') + '?=').join('\r\n ')
}

type Message = {to: string, subject: string, text: string, idempotencyKey?: string}

function rawMessage(sender: string, {to, subject, text, idempotencyKey}: Message) {
  check(typeof text === 'string' && text.trim() && text.length <= 16000 && !text.includes('\0'))
  // A stable Message-ID helps identify retries. Gmail does not guarantee deduplication.
  const id = idempotencyKey ? createHash('sha256').update(idempotencyKey).digest('hex') : randomUUID()
  const body = Buffer.from(text.replace(/\r\n?|\n/g,'\r\n')).toString('base64')
  return Buffer.from([
    'From: Awtad Academy <' + sender + '>', 'To: ' + mailbox(to),
    'Date: ' + new Date().toUTCString().replace('GMT','+0000'),
    'Message-ID: <' + id + '@' + sender.split('@')[1] + '>',
    'Subject: ' + subjectLine(subject), 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
    '', body.match(/.{1,76}/g)!.join('\r\n'), '',
  ].join('\r\n')).toString('base64url')
}

function gmail(config: Credentials, request: GoogleFetch, now: () => number) {
  let cached: {token: string, until: number} | undefined
  let pending: Promise<string> | undefined
  async function refresh() {
    const start = now()
    const result = await exchange(request, config, {grant_type:'refresh_token', refresh_token:config.refresh_token})
    cached = {token: result.access, until: start + (Math.min(result.seconds,3600) - 60) * 1000}
    return result.access
  }
  function access() {
    if (cached && now() < cached.until) return cached.token
    return pending ??= refresh().finally(() => { pending = undefined })
  }
  return async (message: Message) => {
    const raw = rawMessage(config.sender,message)
    const token = await access()
    try {
      await sendRaw(request,config.sender,token,raw)
    } catch {
      // A timeout may happen after acceptance. Do not replay the message here.
      if (cached?.token === token) cached = undefined
      throw new Error('Gmail delivery unavailable.')
    }
  }
}

export function configuredMail(env: NodeJS.ProcessEnv, request: GoogleFetch = fetch, now = Date.now): Mail {
  const provider = env.AWTAD_MAIL_PROVIDER ?? 'generic'
  check(provider === 'generic' || provider === 'gmail', 'Choose generic or gmail for AWTAD_MAIL_PROVIDER.')
  if (provider === 'generic') {
    check(!env.AWTAD_GMAIL_CREDENTIALS_FILE, 'Select Gmail explicitly or remove Gmail settings.')
    return {mailer: configuredMailer(env)}
  }
  check(!env.AWTAD_EMAIL_URL && !env.AWTAD_EMAIL_KEY_FILE && !env.AWTAD_REMINDER_URL && !env.AWTAD_REMINDER_KEY_FILE,
    'Remove generic mail settings before selecting Gmail.')
  const codes = env.AWTAD_EMAIL_LOGIN === '1'
  const reminders = env.AWTAD_REMINDER_EMAIL === '1'
  if (!codes && !reminders) return {}
  try {
    const config = credentials(JSON.parse(privateText(env.AWTAD_GMAIL_CREDENTIALS_FILE)))
    check(config.client_id !== env.AWTAD_GOOGLE_CLIENT_ID?.trim())
    const send = gmail(config,request,now)
    return {
      mailer: codes ? async delivery => send(codeMessage(delivery)) : undefined,
      reminder: reminders ? send : undefined,
    }
  } catch {
    throw new ApiError(400,'INVALID','Check the private Gmail file and use a separate Gmail client.')
  }
}
