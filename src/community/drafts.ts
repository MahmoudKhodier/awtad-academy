import type { Actor, Route } from '../core/types'
import type { Category, MediaDraft } from './model'

export type MessageDraft = { title: string; body: string; category: Category; media: MediaDraft }

// An authenticated snapshot is a short-lived owner. A new login (even with
// the same account ID) cannot recover drafts from a previous session.
const drafts = new WeakMap<Actor, Map<string, MessageDraft>>()

export function conversationDraft(actor: Actor, demo: boolean, route: Route, contact?: string) {
  // A board is single-use and an office broadcast has a changing audience.
  if (!contact || (actor.role !== 'parent' && actor.role !== 'teacher') || route.sub === 'board') return
  const key = JSON.stringify([demo, actor.role, actor.id, contact, route.sub, route.sub === 'compose' ? null : route.id])
  return {
    read: () => drafts.get(actor)?.get(key),
    remember(draft: MessageDraft) {
      const list = drafts.get(actor) ?? new Map<string, MessageDraft>()
      list.delete(key)
      list.set(key, draft)
      // Include finished attachments in the limit. Never persist them to disk.
      if (list.size > 8) list.delete(list.keys().next().value!)
      drafts.set(actor, list)
    },
    forget(draft: MessageDraft) {
      const list = drafts.get(actor)
      if (list?.get(key) === draft) list.delete(key)
    },
  }
}
