import type { Lang } from '../core/types'
import type { Destination, PushStatus } from './types'

// The packaged web app registers its own worker. Never register another one,
// use a parent scope, or touch another app's push subscription.
const scope = () => new URL('./',location.href).href
const storageKey = () => 'awtad.push.v1.' + scope()
export async function readProof() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(storageKey())
}
export async function saveProof(value?:string) {
  if (value) window.localStorage.setItem(storageKey(),value)
  else window.localStorage.removeItem(storageKey())
}
async function registration() {
  if (typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator) ||
    !('Notification' in window) || !('PushManager' in window)) return
  const worker = await navigator.serviceWorker.getRegistration(scope())
  const expected = new URL('awtad-sw.js',scope()).href
  if (worker?.scope !== scope() || !worker.active || !worker.pushManager ||
    [worker.active,worker.installing,worker.waiting].some(w => w && w.scriptURL !== expected)) return
  return worker
}

export const configured = (status:PushStatus) => !!status.webKey
export async function available() {
  return !!await registration()
}
export async function enabled() {
  const worker = await registration()
  return !!worker && Notification.permission === 'granted' && !!await worker.pushManager.getSubscription()
}

function applicationKey(value:string) {
  const raw = atob(value.replace(/-/g,'+').replace(/_/g,'/'))
  return Uint8Array.from(raw,c => c.charCodeAt(0))
}

export async function requestDevice(status:PushStatus,_lang:Lang,current:()=>boolean):Promise<Destination> {
  if (!status.webKey) throw new Error('UNSUPPORTED')
  // Request permission synchronously from the button gesture, before any await.
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted')
    throw new Error('DENIED')
  const worker = await registration()
  if (!worker) throw new Error('UNSUPPORTED')
  const key = applicationKey(status.webKey)
  let subscription = await worker.pushManager.getSubscription()
  if (!current()) throw new Error('STALE')
  if (subscription) {
    const previous = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0))
    if (previous.length !== key.length || previous.some((byte,i) => byte !== key[i])) {
      await subscription.unsubscribe()
      subscription = null
    }
  }
  if (!current()) throw new Error('STALE')
  subscription ??= await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
  const {keys} = subscription.toJSON()
  if (!keys?.auth || !keys.p256dh) throw new Error('UNSUPPORTED')
  return {channel:'web',endpoint:subscription.endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}}
}

export async function disableDevice() {
  const worker = await registration()
  if (!worker) return
  const notifications = await worker.getNotifications?.({tag:'awtad-update'}).catch(() => [])
  for (const item of notifications ?? []) if (item.tag === 'awtad-update') item.close()
  const subscription = await worker.pushManager.getSubscription()
  if (subscription) await subscription.unsubscribe()
}
