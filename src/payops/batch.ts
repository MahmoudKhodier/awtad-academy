import type {Academy, Actor, Entry, Mutation, T} from '../core/types'
import {applyBatch} from '../core/records'
import {decide, sameEntry} from '../finance/model'
import {financeIssue} from '../finance/policy'
import {isAmount, money} from '../finance/money'
import {isNetwork, networkName, validDestination} from '../finance/transfer'
import {latestWallet} from './policy'
import {calculationMatches} from './salary'

function active(data:Academy,e:Entry) {
  return data.people.some(p=>p.active && p.id===e.staffId && p.role!=='manager')
}
export function canApprove(data:Academy,e:Entry) {
  return e.kind==='salary' && e.fields.status==='pending' && e.fields.ack==='confirmed' &&
    active(data,e) && (!e.fields.calculation || calculationMatches(e,data))
}

export function approvalBatch(a:Actor,data:Academy,rows:Entry[]):Mutation[]|undefined {
  const [first] = rows
  if (a.role!=='manager' || !first || rows.length>500 || new Set(rows.map(e=>e.id)).size!==rows.length ||
      rows.some(e=>e.fields.month!==first.fields.month || e.fields.currency!==first.fields.currency ||
      !sameEntry(e,data.entries.find(r=>r.id===e.id)) || !canApprove(data,e))) return
  const changes = rows.map(e=>({collection:'entries' as const,record:decide(e,a,'approved','')}))
  const after = applyBatch(data,changes)
  if (changes.some(({record},i)=>financeIssue(a,record,rows[i],data,after))) return
  return changes
}

export function destination(data:Academy,e:Entry) {
  const f = e.fields
  if (e.kind!=='salary' || f.status!=='approved' || f.ack!=='confirmed' || f.currency!=='EGP' ||
      !isAmount(f.amount) || !active(data,e)) return
  const wallet = latestWallet(data.entries,e.staffId!)
  if (!wallet || wallet.fields.status!=='verified' || !wallet.fields.reviewerId ||
      !isNetwork(wallet.fields.network) || !validDestination(wallet.fields.network,wallet.fields.destination)) return
  return {network:wallet.fields.network,value:wallet.fields.destination}
}

export function sum(rows:Entry[]) {
  return rows.reduce((n,e)=>n+BigInt(e.fields.amount),0n)
}

export function transferText(a:Actor,data:Academy,rows:Entry[],t:T) {
  const [first] = rows
  if (a.role!=='manager' || !first || new Set(rows.map(r=>r.staffId)).size!==rows.length) return
  const lines = [t('كشف التحويلات · للمراجعة فقط','Transfer list · for review only')+' · '+first.fields.month]
  for (const e of rows) {
    if (e.fields.month!==first.fields.month || !sameEntry(e,data.entries.find(r=>r.id===e.id))) return
    const wallet = destination(data,e)
    if (!wallet) return
    const p = data.people.find(person=>person.id===e.staffId)!
    const name = t(p.name,p.nameEn || p.name).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ')
    lines.push([name,p.id,networkName(wallet.network,t),wallet.value,money(e.fields.amount,'EGP')].join(' · '))
  }
  lines.push(t('الإجمالي','Total')+' · '+money(sum(rows),'EGP'))
  return lines.join('\n')
}