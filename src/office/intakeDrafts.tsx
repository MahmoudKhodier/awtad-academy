import React, {createContext, useMemo, type ReactNode} from 'react'
import type {Registration} from '../core/types'

export type ApplicationDraft = {
  mode:'contacted'|'accepted'|'declined'
  response:string
  reason:string
  teacher:string
  code:string
  originalCode:string
}

// Keep edits only for the same authorised, in-memory record. A new snapshot
// never inherits an earlier draft, even if it reuses the same registration ID.
// No student data goes into history or persistent storage.
type Drafts = WeakMap<Registration,ApplicationDraft>
export const IntakeDrafts = createContext<Drafts | undefined>(undefined)
export function IntakeDraftScope({owner,children}:{owner:string;children:ReactNode}) {
  const drafts = useMemo<Drafts>(()=>new WeakMap(),[owner])
  return <IntakeDrafts.Provider value={drafts}>{children}</IntakeDrafts.Provider>
}
