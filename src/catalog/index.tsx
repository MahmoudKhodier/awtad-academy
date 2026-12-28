import React from 'react'
import { ActivityAccent } from '../ui'
import { Apply } from './Apply'
import { About, Contact, PolicyScreen } from './Information'
import { Program, Registered } from './Program'
import { activityActions } from './palette'
import type { CatalogProps } from './shared'

export { clearCatalogDrafts } from './drafts'

export function CatalogScreen(p: CatalogProps) {
  const {name, activity = 'online', sub} = p.route
  switch (name) {
    case 'program': return <Program key={activity} p={p} activity={activity}/>
    case 'register': return <ActivityAccent.Provider value={activityActions[activity]}>
      <Apply key={[activity, sub, p.actor.role, p.actor.id, p.demo].join('/')} p={p} activity={activity}/>
    </ActivityAccent.Provider>
    case 'registered': return <Registered key={[activity, sub, p.route.id, p.actor.role, p.actor.id, p.demo].join('/')} p={p} activity={activity}/>
    case 'rules':
    case 'privacy':
    case 'refund': return <PolicyScreen p={p} policy={name}/>
    case 'contact': return <Contact p={p}/>
    case 'about': return <About p={p}/>
    default: return null
  }
}
