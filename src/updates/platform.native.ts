import { useSyncExternalStore } from 'react'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'
import { checkNative, pendingNative, type Phase, type Release } from './state'

// ON_LOAD owns startup, the launch timeout, background downloads and recovery.
// A second JS check on mount can race the native startup procedure.
export function useAppUpdates() {}

// Expo 54 can set isUpdatePending after a fetch that returned isNew=false.
// Keep the actual result for this JS session, even if Settings was closed
// while the request was running. ON_LOAD owns the next cold start.
let manual: {phase: Phase; checkedAt?: number} | undefined
const getManual = () => manual
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function setManual(phase: Phase, checkedAt?: number) {
  manual = {phase, checkedAt}
  for (const listener of listeners) listener()
}

export function useRelease(): Release {
  const sdk = Updates.useUpdates()
  const current = sdk.currentlyRunning
  const result = useSyncExternalStore(subscribe, getManual, getManual)
  const enabled = Updates.isEnabled && !__DEV__
  const busy = sdk.isStartupProcedureRunning || sdk.isChecking || sdk.isDownloading
  const phase = !enabled ? 'embedded'
    : sdk.isDownloading ? 'downloading' : busy ? 'checking'
    : result?.phase ?? pendingNative(sdk) ?? (sdk.checkError || sdk.downloadError ? 'failed' : 'current')
  const check = async () => {
    if (!enabled || result !== getManual() || ['checking','downloading','ready','rollback'].includes(phase)) return
    setManual('checking')
    const outcome = await checkNative(Updates, () => setManual('downloading'))
    setManual(outcome, Date.now())
  }
  const version = Constants.expoConfig?.version ?? '—'
  return {
    phase, emergency: current.isEmergencyLaunch, check: enabled ? check : undefined,
    version: current.updateId ? version + ' · ' + current.updateId.slice(0, 8) : version,
    checkedAt: result?.checkedAt ?? sdk.lastCheckForUpdateTimeSinceRestart?.getTime(),
    releasedAt: current.createdAt?.getTime(),
  }
}
