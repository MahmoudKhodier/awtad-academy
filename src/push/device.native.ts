import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import type { Lang } from '../core/types'
import type { Destination, PushStatus } from './types'

const storageKey = 'awtad-push-v1'
const channelId = 'awtad-updates'
const android = Platform.OS === 'android'
const channels = android && Number(Platform.Version) >= 26
const projectId = Constants.expoConfig?.extra?.eas?.projectId

export function readProof() { return SecureStore.getItemAsync(storageKey) }
export function saveProof(value?:string) {
  return value ? SecureStore.setItemAsync(storageKey,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}) :
    SecureStore.deleteItemAsync(storageKey)
}
export const configured = (status:PushStatus) => !!status.expo
export async function available() {
  return !!projectId && Constants.appOwnership !== 'expo' &&
    (Platform.OS === 'ios' || android && Constants.expoConfig?.extra?.awtadAndroidPush === true)
}
export async function enabled() {
  if (!await available() || !(await Notifications.getPermissionsAsync()).granted) return false
  if (!channels) return true
  const channel = await Notifications.getNotificationChannelAsync(channelId)
  return !!channel && channel.importance !== Notifications.AndroidImportance.NONE
}

export async function requestDevice(status:PushStatus,lang:Lang,current:()=>boolean):Promise<Destination> {
  if (!configured(status) || !await available()) throw new Error('UNSUPPORTED')
  if (channels) await Notifications.setNotificationChannelAsync(channelId,{
    name:lang === 'en' ? 'Academy updates' : 'تحديثات الأكاديمية',
    importance:Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE, showBadge:false,
  })
  const permission = await Notifications.getPermissionsAsync()
  if (!current()) throw new Error('STALE')
  if (!permission.granted && permission.canAskAgain)
    await Notifications.requestPermissionsAsync({ios:{allowAlert:true,allowSound:false,allowBadge:false}})
  if (!await enabled()) throw new Error('DENIED')
  if (!current()) throw new Error('STALE')
  const result = await Notifications.getExpoPushTokenAsync({projectId})
  return {channel:'expo',token:result.data}
}

export async function disableDevice() {
  await Notifications.setAutoServerRegistrationEnabledAsync(false).catch(() => {})
  await Notifications.unregisterForNotificationsAsync().catch(() => {})
  const displayed = await Notifications.getPresentedNotificationsAsync().catch(() => [])
  for (const item of displayed) if (item.request.content.data?.awtadUpdate === 1)
    await Notifications.dismissNotificationAsync(item.request.identifier).catch(() => {})
}
