import React, { useMemo } from 'react'
import type { ScreenProps } from '../core/types'
import { Empty } from '../ui'
import { Community } from './common'
import { Library } from './library'
import { BoardComposer, type BoardProps } from './composer'
import { Messages, RequiredNotice } from './messages'
import { workspace } from './model'

export { AssignedReadings } from './library'
export { pendingAcknowledgements, acknowledge } from './model'

export function CommunityScreen({ boardImage, onBoardConsumed, ...props }: ScreenProps & BoardProps) {
  const { actor, data, route, t } = props
  const scope = useMemo(() => workspace(data, actor), [data, actor])
  if (actor.role === 'visitor') return <Empty title={t('سجّل الدخول أولًا', 'Sign in first')} />
  return <Community.Provider value={{ ...props, scope }}
    key={JSON.stringify([actor.id, actor.role, actor.branchScope, props.demo, props.student?.id, route.name, route.sub, route.id])}>
    {scope.pending.length ? <RequiredNotice key={scope.pending[0].id} /> :
      route.name === 'library' ? <Library /> :
      route.sub === 'board' ? <BoardComposer boardImage={boardImage} onBoardConsumed={onBoardConsumed} /> : <Messages />}
  </Community.Provider>
}
