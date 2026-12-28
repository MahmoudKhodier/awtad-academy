import type {Academy, Ticket} from '../core/types.ts'
import {isAmount, isCurrency, type Currency} from '../finance/money.ts'
import type {Plan} from './terms.ts'

// The application instant is the ticket's immutable, server-stamped createdAt.
// Never put receipt identifiers, payment evidence or attendance in the ticket.
export type WithdrawalQuote = {tuitionId:string; amount:string; paid:string; currency:Currency}

export function validWithdrawalQuote(value:unknown):value is WithdrawalQuote {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false
  const {tuitionId,amount,paid,currency}=value as WithdrawalQuote
  return Object.keys(value).length===4 && typeof tuitionId==='string' &&
    /^[a-zA-Z0-9][\w.:-]{0,119}$/.test(tuitionId) && isCurrency(currency) && isAmount(amount) &&
    (paid==='0' || isAmount(paid) && BigInt(paid)<=BigInt(amount))
}

export const refundDeduction=(paid:bigint)=>(paid+BigInt(5))/BigInt(10)

export function matchesApplication(ticket:Ticket,plan:Plan) {
  const {term,entry}=plan, ref=ticket.stopTerm, quote=ticket.withdrawalQuote
  return ticket.kind==='withdraw' && ticket.preStart===true && ticket.starts===undefined &&
    ticket.studentId===term.studentId && ref?.id===term.id && ref.activity==='online' &&
    ref.start===term.start && ref.end===term.end && plan.mode==='current' &&
    validWithdrawalQuote(quote) && quote.tuitionId===entry.id &&
    quote.amount===plan.amount && quote.currency===plan.currency
}

// Only an approval in this same transaction can override the usual office
// withdrawal cutoff. Never revive old tickets during later maintenance.
export function approvedApplication(data:Academy,plan:Plan,now:Date) {
  const instant=now.toISOString()
  const ticket=data.tickets.find(r=>r.status==='approved' && r.handledAt===instant && r.handledBy &&
    Date.parse(r.createdAt)<=now.getTime() && matchesApplication(r,plan))
  return ticket?.withdrawalQuote
}
