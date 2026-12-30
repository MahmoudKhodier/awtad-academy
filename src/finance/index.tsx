import React from 'react'
import {NoticeBox} from '../ui'
import {FinanceContext,type FinanceProps} from './common'
import {otherTuition} from '../billing/model'
import {financeRows} from './model'
import {canReadBalance} from '../balance/model'
import {withBookingView} from '../requests/booking'
import {Parents, Reviews} from './payments'
import {Payroll} from './payroll'
import {Ledger} from './ledger'

export function FinanceScreen(props: FinanceProps) {
  const {actor, route, data, t} = props
  // Distinguish a replacement snapshot from a rerender caused by typing or a busy indicator.
  const viewEpoch = React.useRef(0)
  const snapshot = React.useMemo(()=>Symbol('finance snapshot'),[data,data.revision])
  const office = actor.role === 'manager' || actor.role === 'coordinator'
  const screen = route.name === 'payments' ? (actor.role === 'parent' ? <Parents/> : office && <Reviews/>) :
    route.name === 'payroll' && (office || actor.role === 'teacher') ? <Payroll/> :
    route.name === 'finance' && actor.role === 'manager' && <Ledger/>
  if (!screen) return <NoticeBox tone="error" text={t('هذه الصفحة غير متاحة لهذا الحساب.', 'This page is unavailable for this account.')}/>
  const entries=financeRows(props)
  // Only managers reconcile executed transfers with payroll. Other roles
  // and the general ledger never need transfer terms in their view.
  if(route.name==='payroll' && actor.role==='manager'){
    for(const e of data.entries) if(e.kind==='studentTransfer'||e.kind==='transferSplit') entries.push(e)
  }
  const payments=route.name==='payments'
  if (payments) {
    for (const e of data.entries) if (canReadBalance(actor,e,data)) entries.push(e)
    const teachers=new Set(data.students.filter(s=>actor.studentIds.includes(s.id) &&
      (actor.branchScope===undefined || actor.branchScope===s.branch)).map(s=>s.teacherId))
    for (const e of data.entries) if (e.kind==='slot' && e.fields.active==='1' && !e.studentId && !e.recipientId &&
        e.staffId && (actor.role==='manager' || teachers.has(e.staffId))) entries.push(e)
  }
  // The offline demo has a full school before financeRows hides unrelated proof.
  const visible=payments && props.demo && actor.role==='parent' && !actor.bookingView ? withBookingView(actor,data) : actor
  const totals=payments && props.demo && actor.role==='parent' ? otherTuition(actor,data) : data.sharedTuition
  const scoped = {...props, actor:visible, snapshot, viewEpoch, data: {...data, entries, sharedTuition:totals}}
  return <FinanceContext.Provider key={JSON.stringify([actor.role, actor.id, route.name, props.student?.id,route.id,route.sub])}
    value={scoped}>{screen}</FinanceContext.Provider>
}
