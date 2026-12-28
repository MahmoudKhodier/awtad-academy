import type {Entry,T} from '../core/types'
import {isAmount,money,type Currency} from './money'

export function monthlyBudget(rows: Entry[], month: string, currency: string, except?: string) {
  return rows.find(r => r.kind === 'budget' && r.id !== except && r.fields.month === month && r.fields.currency === currency)
}

export function receiptAmount(fields: Entry['fields']) {
  return BigInt(fields.amount) + BigInt(fields.support ?? '0')
}

export function monthTotals(rows: Entry[], month: string, currency: Currency) {
  let subscriptions = BigInt(0), changes = BigInt(0), support = BigInt(0), otherIncome = BigInt(0)
  let expenses = BigInt(0), salaries = BigInt(0)
  const budgetRecord = monthlyBudget(rows,month,currency)
  const budget = budgetRecord && isAmount(budgetRecord.fields.amount) ? BigInt(budgetRecord.fields.amount) : undefined
  let receiptCount = 0, salaryCount = 0
  for (const {fields: f, kind} of rows) {
    if (f.month !== month || f.currency !== currency || !isAmount(f.amount)) continue
    const amount = BigInt(f.amount)
    if (kind === 'receipt' && f.status === 'approved') {
      if (f.purpose === 'subscription') subscriptions += amount
      else if (f.purpose === 'change') changes += amount
      else if (f.purpose === 'sponsorship') support += amount
      else continue
      if (isAmount(f.support) && f.purpose !== 'sponsorship') support += BigInt(f.support)
      receiptCount++
    } else if (kind === 'expense' && f.status === 'posted') {
      if (f.direction === 'income') otherIncome += amount
      if (f.direction === 'expense') expenses += amount
    } else if (kind === 'salary' && f.status === 'approved') {
      salaries += amount
      salaryCount++
    }
  }
  const income = subscriptions + changes + support + otherIncome
  const spending = expenses + salaries
  return {currency, subscriptions, changes, support, otherIncome, income, receiptCount, salaryCount,
    expenses, salaries, spending, net: income - spending, budget,
    remaining: budget === undefined ? undefined : budget - spending}
}

export type Totals = ReturnType<typeof monthTotals>
export function summaryLines(s: Totals, t: T): [string, string][] {
  const format = (n?: bigint) => n === undefined ? t('لم تُحدَّد', 'Not set') : money(n, s.currency)
  return [
    [t('الاشتراكات والحصص التجريبية', 'Subscriptions and trials'), format(s.subscriptions)],
    [t('تغييرات المواعيد والمدد', 'Schedule changes'), format(s.changes)],
    [t('دعم الطلاب', 'Sponsorship'), format(s.support)],
    [t('إيرادات أخرى', 'Other income'), format(s.otherIncome)],
    [t('إجمالي الإيرادات', 'Total income'), format(s.income)],
    [t('المصروفات دون الرواتب', 'Non-payroll expenses'), format(s.expenses)],
    [t('الرواتب المعتمدة', 'Approved salaries'), format(s.salaries)],
    [t('إجمالي المصروفات', 'Total spending'), format(s.spending)],
    [t('الصافي', 'Net'), format(s.net)],
    [t('ميزانية الشهر', 'Monthly budget'), format(s.budget)],
    [t('المتبقي من الميزانية', 'Budget remaining'), format(s.remaining)],
  ]
}

export function statement(s: Totals, month: string, t: T) {
  return [
    t('أكاديمية أوتاد · ملخص الشهر', 'Awtad Academy · Monthly summary') + ' · ' + month + ' · ' + s.currency,
    t('إيصالات معتمدة', 'Approved receipts') + ' · ' + s.receiptCount,
    t('رواتب معتمدة', 'Approved salary records') + ' · ' + s.salaryCount,
    ...summaryLines(s,t).map(([name, total]) => name + '   ' + total),
    t('سجل داخلي وفق الشهر المختار. لا يثبت تحويل أموال.', 'Internal records for the selected month. No transfer is implied.'),
  ].join('\n')
}
