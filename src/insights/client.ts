import { parseDate, plusDays } from '../core/time'
import type { Academy, Student, T } from '../core/types'

export type UsageState = 'signedIn'|'waiting'|'unlinked'|'unknown'
export type UsageRow = { studentId:string; state:UsageState; activatedOn?:string; lastLoginOn?:string }
export type UsageSnapshot = { revision:number; asOf:string; students:UsageRow[] }
export type InsightsRequest = () => Promise<UsageSnapshot|undefined>

type Call = <T>(name:string,body?:unknown,token?:string)=>Promise<T>
export function insightsFor(call:Call) {
  return async (token:string):Promise<UsageSnapshot> => {
    const result = await call<UsageSnapshot>('insights',undefined,token)
    const ids = new Set<string>()
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0 ||
        !parseDate(result.asOf) || !Array.isArray(result.students)) throw new Error('NETWORK')
    for (const row of result.students) {
      if (!row || typeof row.studentId !== 'string' || !row.studentId || ids.has(row.studentId) ||
          !['signedIn','waiting','unlinked','unknown'].includes(row.state) ||
          (row.activatedOn !== undefined && (!parseDate(row.activatedOn) || row.activatedOn > result.asOf)) ||
          (row.lastLoginOn !== undefined && (!parseDate(row.lastLoginOn) || row.lastLoginOn > result.asOf ||
            (row.activatedOn && row.lastLoginOn < row.activatedOn))) ||
          (row.state === 'signedIn') !== !!row.lastLoginOn ||
          (row.state === 'waiting' && !row.activatedOn) ||
          ((row.state === 'unlinked' || row.state === 'unknown') && row.activatedOn)) throw new Error('NETWORK')
      ids.add(row.studentId)
    }
    return result
  }
}

// Synthetic examples only for the demo seed. Local changes cannot produce real account history.
export function demoUsage(data:Academy, asOf:string):UsageSnapshot {
  const examples = new Map<string,Omit<UsageRow,'studentId'>>([
    ['s1',{state:'signedIn',activatedOn:plusDays(asOf,-2),lastLoginOn:asOf}],
    ['s2',{state:'signedIn',activatedOn:plusDays(asOf,-2),lastLoginOn:asOf}],
    ['s3',{state:'waiting',activatedOn:asOf}],
    ['s4',{state:'waiting',activatedOn:plusDays(asOf,-7)}],
    ['s5',{state:'unlinked'}],
    ['s6',{state:'signedIn',activatedOn:plusDays(asOf,-10),lastLoginOn:plusDays(asOf,-6)}]
  ])
  return {revision:data.revision,asOf,students:data.students.map(({id}) => ({
    studentId:id,...(examples.get(id) ?? {state:'unknown' as const})
  }))}
}

export function recent(day:string|undefined, asOf:string) {
  return !!day && day >= plusDays(asOf,-4) && day <= asOf
}

export function welcomeText(student:Student, t:T) {
  const name = (value:string) => value.trim().split(/\s+/)[0]
  return t('أهلًا بأسرة '+name(student.name)+' في أكاديمية أوتاد. أصبح ملف الطالب متاحًا في حساب ولي الأمر. يمكنكم متابعة الجدول والتقارير من التطبيق. إذا تعذّر الدخول، تواصلوا مع الإدارة.',
    'Welcome to Awtad Academy, '+name(student.nameEn || student.name)+'’s family. The student profile is available in your family account. Open the app to check the schedule and reports. Please contact the office if you need help signing in.')
}
