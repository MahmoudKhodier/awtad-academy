import type { Lang } from '../core/types'

export type Destination =
  | { channel: 'web'; endpoint: string; keys: { p256dh: string; auth: string } }
  | { channel: 'expo'; token: string }

export type PushInput =
  | { action: 'status' | 'unsubscribe' }
  | { action: 'subscribe'; lang: Lang; proof: string; destination: Destination }
  | { action: 'release'; proof: string }
  | { action: 'reminder'; enabled: boolean; lang: Lang }

export type PushStatus = {
  enabled: boolean
  webKey?: string
  expo?: boolean
  proof?: string
  reminder?: { enabled: boolean; time: string; address?: string }
}

export type PushRequest = (input: PushInput) => Promise<PushStatus>
