import { useSyncExternalStore } from 'react'
import type { Actor } from '../core/types'
import { applicationProgress, progressVersion, subscribe } from './drafts'

export function useApplicationProgress(actor: Actor, demo: boolean) {
  useSyncExternalStore(subscribe, progressVersion, progressVersion)
  return applicationProgress(actor, demo)
}
