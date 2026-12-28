export type Phase = 'embedded' | 'portable' | 'unsupported' | 'checking' | 'downloading' | 'current'
  | 'ready' | 'rollback' | 'offline' | 'storage' | 'failed' | 'rejected' | 'recovered'

export interface Release {
  version: string
  phase: Phase
  checkedAt?: number
  releasedAt?: number
  appliedAt?: number
  emergency?: boolean
  check?: () => void
}

// A fast ON_LOAD download can already be running while Expo still signals
// isUpdatePending. A rollback has no updateId and must be handled separately.
export function pendingNative(sdk: {
  isUpdatePending: boolean
  currentlyRunning: {updateId?: string; isEmbeddedLaunch?: boolean}
  downloadedUpdate?: {type: 'new' | 'rollback'; updateId?: string}
}): 'ready' | 'rollback' | undefined {
  if (!sdk.isUpdatePending) return
  const next = sdk.downloadedUpdate
  if (next?.type === 'rollback') return sdk.currentlyRunning.isEmbeddedLaunch ? undefined : 'rollback'
  const currentId = sdk.currentlyRunning.updateId
  if (currentId && next?.updateId && currentId.toLowerCase() === next.updateId.toLowerCase()) return
  return 'ready'
}

// Mirror the subset of the SDK used here, so the decision can also run in Node tests.
interface NativeClient {
  runtimeVersion: string | null
  isEmbeddedLaunch?: boolean
  checkForUpdateAsync(): Promise<{
    isAvailable: boolean
    isRollBackToEmbedded: boolean
    manifest?: object
    reason?: string
  }>
  fetchUpdateAsync(): Promise<{ isNew: boolean; isRollBackToEmbedded: boolean }>
}

export async function checkNative(client: NativeClient, downloading: () => void): Promise<Phase> {
  try {
    if (!client.runtimeVersion) return 'rejected'
    const result = await client.checkForUpdateAsync()
    // A rollback directive has isAvailable=false but must still be fetched.
    if (!result.isAvailable && !result.isRollBackToEmbedded) {
      return result.reason === 'updatePreviouslyFailed' || result.reason === 'rollbackNoEmbeddedConfiguration'
        ? 'rejected' : 'current'
    }
    if (result.isAvailable && (!result.manifest || !('runtimeVersion' in result.manifest) ||
        result.manifest.runtimeVersion !== client.runtimeVersion)) return 'rejected'
    downloading()
    const saved = await client.fetchUpdateAsync()
    if (saved.isRollBackToEmbedded) return client.isEmbeddedLaunch ? 'current' : 'rollback'
    return saved.isNew ? 'ready' : 'failed'
  } catch (error) {
    if (error && typeof error==='object' && 'code' in error && error.code==='ENOSPC') return 'storage'
    // No exception messages, API URLs, credentials or device information in Settings.
    return 'failed'
  }
}
