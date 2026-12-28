import React from 'react'
import type { ScreenProps } from '../core/types'
import { Button, Empty, NoticeBox } from '../ui'
import { draftKey } from './drafts'
import { RequestForm } from './Form'
import { Details, History } from './History'
import { formAction } from './model'
import { familyScope } from './scope'
import { Subscriptions } from './Subscriptions'

export { clearRequestDrafts } from './drafts'

export function FamilyRequests(props:ScreenProps) {
  const {actor,go,t,route} = props
  if (actor.role!=='parent') return <NoticeBox tone="error"
    text={t('هذه الخدمة متاحة لولي الأمر فقط.','Only guardians can use this service.')}/>
  const scope = familyScope(props)
  if (!scope) return <Empty title={t('اختر طالبًا مرتبطًا بحساب الأسرة.','Select a linked student.')}
    action={<Button label={t('حساب الأسرة','Family account')} onPress={()=>go('family')}/>}/>
  const p = {...props,...scope}
  const key = draftKey(p)
  const action = formAction(route)
  if (action) return <RequestForm key={key} p={p} action={action}/>
  if (route.name==='subscriptions') return <Subscriptions key={key} p={p}/>
  if (route.name==='request') return route.id ? <Details key={key} p={p}/> : <History key={key} p={p}/>
  return null
}
