import { useState } from 'react'
import type { Route } from '../core/types'
import type { FamilyProps } from './model'

type Views = {
  schedule: { view: 'upcoming' | 'week' | 'past' | 'changes'; week?: string; limit: number }
  reports: {
    view: 'month' | 'all' | 'compare'
    selected: string
    filter: 'all' | 'attended' | 'absent' | 'excused'
    limit: number
    monthsShown: number
  }
  plan: { day?: string }
  notices: { onlyUnread: boolean; limit: number }
}

// The shell remounts screens on Back but restores the original route object.
// Remember only display choices while that history entry exists, never student records.
const choices = new WeakMap<Route, Map<string, Partial<Views>>>()

export function useFamilyView<K extends keyof Views>(
  { route, actor, demo, student }: FamilyProps, page: K, initial: Views[K],
) {
  const owner = JSON.stringify([demo, actor.id, student.id])
  const [view, setView] = useState<Views[K]>(() => choices.get(route)?.get(owner)?.[page] ?? initial)
  function change(update: Partial<Views[K]>) {
    const next = { ...view, ...update }
    const visit = choices.get(route) ?? new Map<string, Partial<Views>>()
    visit.set(owner, { [page]: next })
    choices.set(route, visit)
    setView(next)
  }
  return [view, change] as const
}
