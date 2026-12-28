import type {Academy, Actor, Entry} from '../core/types'
import {parseDate, today} from '../core/time'
import {isAmount, isCurrency} from '../finance/money'
import {validMonth, validText} from '../finance/validation'
import {isNetwork, validDestination} from '../finance/transfer'
import {calculationMatches, effectiveRate} from './salary'
import {dueDate} from './templates'
import {conversionFields, latestQuote, ownerFields} from './statistics'
import {validReview} from './splitReview'

type Issue = 'denied'|'invalid'|'duplicate'|'staff'
type Fields = Entry['fields']
export function isPayOp(kind:string) {
  return ['payRate','payWallet','expenseTemplate','usdQuote','ownerSnapshot','splitReview'].includes(kind)
}

function addressed(e:Entry) {
  const personal = e.kind==='payRate' || e.kind==='payWallet'
  return isPayOp(e.kind) && e.recipientId===undefined && e.studentId===undefined &&
    (personal ? !!e.staffId : e.staffId===undefined)
}

function own(a:Actor,e:Entry) {
  return (a.role==='teacher' || a.role==='coordinator') && a.id===e.staffId
}

export function canReadPayOp(a:Actor,e:Entry,_data:Academy) {
  return !!a.id && addressed(e) && (a.role==='manager' || own(a,e))
}

function same(actual:Fields,expected:Fields) {
  return Object.keys(actual).length===Object.keys(expected).length &&
    Object.keys(expected).every(key=>actual[key]===expected[key])
}
function only(f:Fields,...keys:string[]) {
  return Object.keys(f).every(k=>keys.includes(k) && typeof f[k]==='string' && !!f[k].trim())
}

export function latestWallet(rows:Entry[],staffId:string) {
  return rows.filter(r=>r.kind==='payWallet' && r.staffId===staffId)
    .sort((a,b)=>Number(b.fields.version)-Number(a.fields.version))[0] as Entry | undefined
}

export function nextVersion(old?:Entry) {
  return String(Number(old?.fields.version ?? 0)+1)
}

export function payOpIssue(a:Actor,e:Entry,old:Entry|undefined,before:Academy,after:Academy):Issue|undefined {
  if (!canReadPayOp(a,e,after) || (old ? !addressed(old) || e.id!==old.id || old.kind!==e.kind ||
      e.authorId!==old.authorId || old.createdAt!==e.createdAt || old.staffId!==e.staffId : a.id!==e.authorId))
    return 'denied'
  const manager = a.role==='manager'
  if (!manager && e.kind!=='payWallet') return 'denied'
  if (e.staffId && !after.people.some(p=>p.id===e.staffId && p.active &&
      (p.role==='teacher' || p.role==='coordinator'))) return 'staff'
  const f = e.fields
  const others = after.entries.filter(r=>r.id!==e.id && r.kind===e.kind)
  switch (e.kind) {
    case 'splitReview':
      if (old) return 'denied'
      return validReview(a,e,before,after) ? undefined : 'invalid'
    case 'payRate': {
      if (old) return 'denied'
      if (!only(f,'currency','amount','month','basis','version') || !validMonth(f.month) || !isAmount(f.amount) ||
          !isCurrency(f.currency) || !['hour','session','month'].includes(f.basis)) return 'invalid'
      const rate = effectiveRate(before.entries,e.staffId!,f.month,f.currency)
      if (f.version!==nextVersion(rate?.fields.month===f.month ? rate : undefined) ||
          others.some(r=>r.staffId===e.staffId && r.fields.month===f.month && r.fields.currency===f.currency &&
            r.fields.version===f.version)) return 'duplicate'
      return
    }
    case 'payWallet': {
      const current = latestWallet(before.entries,e.staffId!)
      if (old) {
        if (!manager || current?.id!==e.id || old.fields.status!=='pending' ||
            !['verified','rejected'].includes(f.status) || !same(f,{...old.fields,status:f.status,reviewerId:a.id}))
          return 'denied'
      } else {
        if (!own(a,e) || f.status!=='pending' || !only(f,'status','version','network','destination')) return 'denied'
        if (f.version!==nextVersion(current) || others.some(r=>r.staffId===e.staffId && r.fields.version===f.version))
          return 'duplicate'
      }
      if (!isNetwork(f.network) || !validDestination(f.network,f.destination)) return 'invalid'
      return
    }
    case 'expenseTemplate': {
      if (old) return old.fields.active==='1' && same(f,{...old.fields,active:'0'}) ? undefined : 'denied'
      if (!only(f,'category','currency','amount','active','start','day') || !validText(f.category,100) ||
          f.category.trim()!==f.category || !validMonth(f.start) || !isAmount(f.amount) || !isCurrency(f.currency) ||
          f.active!=='1' || !/^([1-9]|[12]\d|3[01])$/.test(f.day)) return 'invalid'
      if (others.some(r=>r.fields.active==='1' && r.fields.currency===f.currency &&
          r.fields.category?.trim().toLowerCase()===f.category.toLowerCase())) return 'duplicate'
      return
    }
    case 'usdQuote': {
      if (old) return 'denied'
      const source = before.entries.find(r=>r.id===f.sourceId)
      const next = after.entries.find(r=>r.id===f.sourceId)
      if (!source || !next || !parseDate(f.date) || f.date>today()) return 'invalid'
      const prior = latestQuote(before.entries,f.sourceId)
      const expected = conversionFields(source,f.date,f.rate,prior)
      if (!expected || !same(f,expected) || !conversionFields(next,f.date,f.rate)) return 'invalid'
      if ((prior?.fields.date===f.date && prior.fields.rate===f.rate) ||
          others.some(r=>r.fields.sourceId===f.sourceId && r.fields.version===f.version)) return 'duplicate'
      return
    }
    case 'ownerSnapshot': {
      if (old) return 'denied'
      if (!validMonth(f.month) || f.month>today().slice(0,7) || !same(f,ownerFields(before,f.month)) ||
          !same(f,ownerFields(after,f.month,before.revision))) return 'invalid'
      if (others.some(r=>r.fields.month===f.month && r.fields.version===f.version)) return 'duplicate'
      return
    }
    default: return 'denied'
  }
}

// Existing finance rules lock the entire calculation and template link on updates.
export function payExtensionIssue(a:Actor,e:Entry,old:Entry|undefined,before:Academy,after:Academy):Issue|undefined {
  const f = e.fields
  if (e.kind==='salary') {
    if (old?.fields.status==='pending' && f.status==='approved' && a.role==='manager') {
      // A single legacy agreed amount keeps its original approval rules. Bulk approvals
      // require positive staff acknowledgement and a single month and currency.
      const pending = new Set(before.entries.filter(r=>r.kind==='salary' && r.fields.status==='pending').map(r=>r.id))
      const approvals = after.entries.filter(r=>pending.has(r.id) && r.fields.status==='approved')
      if (approvals.length>1 && (f.ack!=='confirmed' || approvals.some(r=>r.fields.month!==f.month ||
          r.fields.currency!==f.currency) || !after.people.some(p=>p.id===e.staffId && p.active))) return 'invalid'
    }
    if (f.calculation===undefined)
      return Object.keys(f).some(k=>/^calc\d+$/.test(k)) ? 'invalid' : undefined
    if (old && (a.role!=='manager' || f.status==='cancelled')) return
    if ((old && f.ack!=='confirmed') || !calculationMatches(e,before) || !calculationMatches(e,after)) return 'invalid'
  }
  if (e.kind==='expense' && !old && f.templateId!==undefined) {
    const source = before.entries.find(r=>r.kind==='expenseTemplate' && r.id===f.templateId)
    if (!source || dueDate(source,f.month)!==f.date || f.direction!=='expense' ||
        f.currency!==source.fields.currency || f.amount!==source.fields.amount || f.category!==source.fields.category ||
        !after.entries.some(r=>r.id===source.id && r.fields.active==='1')) return 'invalid'
    if (after.entries.some(r=>r.kind==='expense' && r.id!==e.id && r.fields.templateId===source.id &&
        r.fields.month===f.month && r.fields.status!=='void')) return 'duplicate'
  }
}
