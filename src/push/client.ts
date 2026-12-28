import type { Lang } from '../core/types'
import * as device from './device'
import type { PushInput, PushRequest, PushStatus } from './types'

export type { PushInput, PushRequest, PushStatus } from './types'
type Call = <T>(path:string,body?:unknown,token?:string) => Promise<T>
export function pushFor(call:Call) {
  return (token:string|undefined,input:PushInput) => call<PushStatus>('push',input,token)
}

// Device storage contains only a random, revoke-only capability. There is no
// child, account, credential, destination or notification content in it.
let generation = 0
async function forget(proof:string) {
  if (await device.readProof() === proof) await device.saveProof()
}

export async function clearPushDevice(push?:ReturnType<typeof pushFor>) {
  generation++
  const proof = await device.readProof().catch(() => null)
  if (!proof) return
  // A browser reload loses its bearer. Try again with this anonymous proof on
  // the next login if offline. An older release cannot delete a new enrollment.
  const remote = push?.(undefined,{action:'release',proof}).then(() => forget(proof))
  await Promise.all([remote?.catch(() => {}),device.disableDevice().catch(() => {})])
}

export async function subscribe(push:PushRequest,status:PushStatus,lang:Lang) {
  const {proof} = status
  if (!proof) throw new Error('UNSUPPORTED')
  const epoch = generation
  const destination = await device.requestDevice(status,lang,() => epoch === generation)
  if (epoch !== generation) {
    if (!await device.readProof()) await device.disableDevice().catch(() => {})
    throw new Error('STALE')
  }
  try {
    // Persist the revocation capability before requesting a server binding,
    // including if the response to that request gets lost.
    await device.saveProof(proof)
    if (epoch !== generation) throw new Error('STALE')
    const result = await push({action:'subscribe',lang,destination,proof})
    if (epoch !== generation || !result.enabled) throw new Error('STALE')
    return result
  } catch (error) {
    const released = await push({action:'release',proof}).catch(() => undefined)
    const stored = await device.readProof().catch(() => null)
    if (stored === proof || (!stored && epoch === generation)) {
      await device.disableDevice().catch(() => {})
      if (released) await forget(proof).catch(() => {})
    }
    throw error
  }
}

export async function unsubscribe(push:PushRequest) {
  const epoch = ++generation
  const proof = await device.readProof().catch(() => null)
  // Retain consent state and offer retry until the server confirms removal.
  const result = await push({action:'unsubscribe'})
  if (epoch === generation && proof && proof === await device.readProof()) {
    await device.disableDevice().catch(() => {})
    await forget(proof)
  }
  return result
}
