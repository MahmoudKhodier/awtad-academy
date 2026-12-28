import type {Academy, Entry, T} from '../core/types'
import {digits, parseDate} from '../core/time'
import {monthTotals, receiptAmount, summaryLines, type Totals} from '../finance/totals'
import {currencies, isAmount, money} from '../finance/money'
import {delivered} from './salary'

/** EGP per USD, expressed in millionths. Never infer a rate or use a floating point value. */
export function rateUnits(input:string) {
  const match = /^(\d{1,9})(?:[.٫](\d{1,6}))?$/.exec(digits(input.trim()))
  if (!match) return
  const rate = (match[1]+(match[2] ?? '').padEnd(6,'0')).replace(/^0+/,'')
  return rate || undefined
}

export function rateText(rate:string) {
  const n = rate.padStart(7,'0')
  return n.slice(0,-6)+'.'+n.slice(-6).replace(/0{1,4}$/,'').padEnd(2,'0')
}

export function usdAmount(e:Entry) {
  const f = e.fields
  if (f.currency!=='USD' || !isAmount(f.amount)) return
  if (e.kind==='expense' && f.status==='posted' || e.kind==='salary' && f.status==='approved') return f.amount
  if (e.kind==='receipt' && f.status==='approved' && (!f.support || isAmount(f.support))) return receiptAmount(f).toString()
}

export function latestQuote(rows:Entry[],sourceId:string):Entry|undefined {
  return rows.filter(e=>e.kind==='usdQuote' && e.fields.sourceId===sourceId)
    .sort((a,b)=>Number(b.fields.version)-Number(a.fields.version))[0]
}

export function conversionFields(source:Entry,date:string,rate:string,prior?:Entry) {
  const usd = usdAmount(source)
  if (!usd || !parseDate(date) || typeof rate!=='string' || !/^[1-9]\d{0,14}$/.test(rate)) return
  const egp = ((BigInt(usd)*BigInt(rate)+500000n)/1000000n).toString()
  return {sourceId:source.id,month:source.fields.month,date,rate,usd,egp,version:String(Number(prior?.fields.version ?? 0)+1)}
}

function totalsRecord(s:Totals) {
  return JSON.stringify(s,(_,v)=>typeof v==='bigint' ? v.toString() : v)
}
function readTotals(raw:string):Totals {
  return JSON.parse(raw,(k,v)=>typeof v==='string' && k!=='currency' ? BigInt(v) : v)
}

export function ownerFields(data:Academy,month:string,revision=data.revision) {
  const sessions = delivered(data,month)
  const rows = data.entries.filter(e=>e.fields.month===month)
  const usd = new Map(rows.flatMap(e=>usdAmount(e) ? [[e.id,e] as const] : []))
  let income = 0n, spending = 0n, converted = 0
  const quotes = new Map<string,Entry>()
  for (const e of rows) {
    if (e.kind!=='usdQuote') continue
    const prior = quotes.get(e.fields.sourceId)
    if (!prior || Number(prior.fields.version)<Number(e.fields.version)) quotes.set(e.fields.sourceId,e)
  }
  for (const [id,source] of usd) {
    const e = quotes.get(id)
    if (!e || !/^\d{1,40}$/.test(e.fields.egp)) continue
    if (source.kind==='receipt' || source.fields.direction==='income') income += BigInt(e.fields.egp)
    else spending += BigInt(e.fields.egp)
    converted++
  }
  const countPending = (kind:Entry['kind'])=>String(rows.filter(e=>e.kind===kind && e.fields.status==='pending').length)
  return {
    month, version:String(revision+1),
    lessons:String(sessions.length), minutes:String(sessions.reduce((sum,l)=>sum+l.duration,0)),
    teachers:String(new Set(sessions.map(l=>l.teacherId)).size),
    learners:String(new Set(sessions.flatMap(l=>l.attendees)).size),
    pendingReceipts:countPending('receipt'), pendingSalaries:countPending('salary'),
    EGP:totalsRecord(monthTotals(rows,month,'EGP')), USD:totalsRecord(monthTotals(rows,month,'USD')),
    converted:String(converted), unconverted:String(usd.size-converted),
    equivalentIncome:String(income), equivalentSpending:String(spending),
  }
}

export function ownerText(f:Entry['fields'],t:T) {
  const lines = [
    t('أوتاد · إحصائيات الشهر','Awtad · Monthly statistics')+' · '+f.month,
    t('حصص موثّقة','Validated lessons')+' · '+f.lessons+'   '+t('دقائق','Minutes')+' · '+f.minutes,
    t('طلاب حضروا','Students attending')+' · '+f.learners+'   '+t('معلّمون','Teachers')+' · '+f.teachers,
    t('قيد المراجعة','Awaiting review')+' · '+t('إيصالات','Receipts')+' '+f.pendingReceipts+'   '+t('رواتب','Salaries')+' '+f.pendingSalaries,
  ]
  for (const c of currencies) {
    const totals = readTotals(f[c])
    lines.push('',c+' · '+t('إيصالات معتمدة','Approved receipts')+' '+totals.receiptCount+
      '   '+t('رواتب معتمدة','Approved salaries')+' '+totals.salaryCount,
      ...summaryLines(totals,t).map(([label,value])=>label+' · '+value))
  }
  if (f.converted!=='0' || f.unconverted!=='0') lines.push('',
    t('مقابل قيود الدولار فقط · خارج إجماليات الجنيه','USD equivalents only · excluded from EGP totals'),
    t('بسعر مسجّل','With rate')+' '+f.converted+'   '+t('بدون سعر','Without rate')+' '+f.unconverted,
    t('إيرادات','Income')+' · '+money(f.equivalentIncome,'EGP'),
    t('مصروفات','Spending')+' · '+money(f.equivalentSpending,'EGP'))
  return lines.join('\n')
}