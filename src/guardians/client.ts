import { digits } from '../core/time.ts'

export type Purpose = 'sibling' | 'change-current' | 'change-new'
type Proof = {challenge: string, otp: string}
export type GuardianInput =
  | {action: 'status'}
  | {action: 'request-link', code: string}
  | ({action: 'confirm-link', code: string} & Proof)
  | {action: 'request-email', email: string}
  | ({action: 'verify-current' | 'confirm-email', email: string} & Proof)
  | {action: 'cancel', challenge: string}

export type GuardianResult =
  | {kind: 'status', enabled: boolean, address?: string, invited: boolean}
  | {kind: 'sent', challenge: string, purpose: Purpose, expiresInSeconds: number}
  | {kind: 'linked', studentId: string}
  | {kind: 'changed'}
  | {kind: 'cancelled'}
  | {kind: 'error', code: string}

export type GuardianRequest = (input: GuardianInput) => Promise<GuardianResult | undefined>
type Request = <T>(path: string, body?: unknown, token?: string) => Promise<T>

export function guardianFor(request: Request) {
  return (token: string, input: GuardianInput) => request<GuardianResult>('guardians', input, token)
}

// Use one plain mailbox only. Keep the office path for other address formats.
export function mailbox(value: unknown) {
  if (typeof value !== 'string' || value.length > 254 || /[^\x20-\x7e]/.test(value)) return
  const address = value.trim().toLowerCase()
  const [local, domain, extra] = address.split('@')
  if (!local || !domain || extra !== undefined || local.length > 64 || domain.length > 253 ||
      !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) return
  const labels = domain.split('.')
  if (labels.length >= 2 && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return address
}

export function verificationDigits(value: string) {
  return digits(value).replace(/[\s-]/g, '')
}
