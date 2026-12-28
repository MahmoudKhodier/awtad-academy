import type {Entry} from '../core/types'
import {parseDate} from '../core/time'
import {validMonth} from '../finance/validation'

export function dueDate(template:Entry,month:string) {
  const f = template.fields
  if (template.kind!=='expenseTemplate' || f.active!=='1' || !validMonth(month) || month<f.start ||
      !/^([1-9]|[12]\d|3[01])$/.test(f.day)) return
  for (let d=Number(f.day);d>=1;d--) {
    const date = month+'-'+String(d).padStart(2,'0')
    if (parseDate(date)) return date
  }
}

export function templateExpense(template:Entry,month:string) {
  const date = dueDate(template,month)
  if (!date) return
  const {category,amount,currency} = template.fields
  return {category,amount,currency,month,date,status:'posted',direction:'expense',templateId:template.id}
}