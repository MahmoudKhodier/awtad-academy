import React from 'react'
import type {ScreenProps} from '../core/types'
import {AccountsScreen} from './Accounts'
import {ImportScreen} from './Import'
export {Activate} from './Activate'

export function Onboarding(p:ScreenProps) {
  if (p.actor.role!=='manager') return null
  return p.route.sub==='import' ? <ImportScreen key={p.actor.id} {...p}/> : <AccountsScreen key={p.actor.id+(p.route.id ?? '')} {...p}/>
}
