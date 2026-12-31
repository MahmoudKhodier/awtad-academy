import type { Activity, Registration, T } from '../core/types'
import { digits, parseDate, today, uid } from '../core/time'
import { branchLabel } from '../core/branch'
import { branchName, intentName, intents, type Branch, type Fact, type Intent } from './content'

export type Stage = 'student' | 'options' | 'review'
export const stages: readonly Stage[] = ['student','options','review']
export function stageName(t: T, stage: Stage) {
  if (stage === 'student') return t('بيانات الطالب', 'Student details')
  if (stage === 'options') return t('تفاصيل الطلب', 'Request details')
  return t('مراجعة الطلب', 'Review request')
}
export function stageTitle(t: T, stage: Stage) {
  return t('الخطوة ', 'Step ') + (stages.indexOf(stage)+1) + t(' من ', ' of ') + stages.length + ' · ' + stageName(t,stage)
}

export type Application = {
  name: string
  age: string
  birth: string
  guardian: string
  phone: string
  email: string
  residence: string
  teacher: '' | 'male' | 'female'
  period: '' | 'month' | 'half'
  sponsorship: string
  level: string
  previous: '' | 'yes' | 'no'
  branch: Branch
  track: '' | 'boys' | 'girls' | 'sahab' | 'youth'
  schedule: 'choose' | 'ask'
  days: number[]
  time: string
  notes: string
  agreed: boolean
}
export type ApplicationEdit = Partial<Application> | ((latest: Application) => Partial<Application>)

export function emptyForm(branch: Branch = 'first'): Application {
  return {
    name: '', age: '', birth: '', guardian: '', phone: '', email: '', residence: '', teacher: '', period: '',
    sponsorship: '', level: '', previous: '', branch, track: '', schedule: 'choose', days: [],
    time: '', notes: '', agreed: false,
  }
}

export function parseStep(activity: Activity, sub?: string) {
  const [requested, step, location] = (sub || '').split(':')
  const intent = intents[activity].find(i => i === requested) ?? intents[activity][0]
  const stage: Stage = step === 'review' || step === 'options' ? step : 'student'
  const branch: Branch = activity === 'onsite' && location === 'fifth' ? 'fifth' : 'first'
  return {intent, stage, branch}
}

export function birthDate(value: string) {
  // Some phone keyboards only have digits and cannot enter date separators.
  const input = digits(value.trim()).replace(/^(\d{2})(\d{2})(\d{4})$/, '$1/$2/$3')
  const parts = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(input)
  const iso = parts ? [parts[4], parts[3].padStart(2,'0'), parts[1].padStart(2,'0')].join('-') : input
  return parseDate(iso) ? iso : ''
}

export function ageInYears(birth: string, now = today()) {
  const date = birthDate(birth)
  if (!date || date > now) return NaN
  return Number(now.slice(0,4)) - Number(date.slice(0,4)) - Number(now.slice(5) < date.slice(5))
}

function years(form: Application, activity: Activity, now: string) {
  const age = digits(form.age.trim())
  return activity === 'online' ? ageInYears(form.birth, now) : /^\d{1,3}$/.test(age) ? Number(age) : NaN
}

export function cleanPhone(value: string) {
  // Contact apps can add bidi marks, nonbreaking spaces and hyphens on copy.
  return digits(value.trim()).replace(/[ ()\u00a0\u061c\u2009\u200e\u200f\u2010\u2011\u202f-]/g, '').replace(/^00/, '+')
}

export function preferredTime(value: string) {
  const time = digits(value.trim())
  const match = /^([01]?\d|2[0-3]):?([0-5]\d)$/.exec(time)
  return match ? match[1].padStart(2,'0') + ':' + match[2] : ''
}

export function hasSchedule(activity: Activity, intent: Intent) {
  return activity === 'online' || activity === 'onsite' || intent === 'trial'
}

export function hasExperience(activity: Activity, intent: Intent) {
  return activity === 'onsite' || (activity === 'football' && intent === 'join')
}

export const dayNames = (t: T) => [
  t('الأحد','Sunday'), t('الاثنين','Monday'), t('الثلاثاء','Tuesday'), t('الأربعاء','Wednesday'),
  t('الخميس','Thursday'), t('الجمعة','Friday'), t('السبت','Saturday'),
]
export const tracks = (t: T) => ({
  boys: t('أولاد','Boys'), girls: t('بنات','Girls'),
  sahab: t('صاحب القرآن','Sahab Al Quran'), youth: t('للشباب','Youth'),
})

export type Issues = Partial<Record<keyof Application, string>>
const letter = /\p{L}/u
// Match the server's text constraints so pasted controls get a specific inline error.
const unsupported = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e]/
export function validate(form: Application, activity: Activity, intent: Intent, stage: Stage, t: T, now = today()): Issues {
  const errors: Issues = {}
  const online = activity === 'online'
  if (stage === 'student') {
    const name = form.name.trim()
    if (!letter.test(name) || /[\r\n]/.test(name)) errors.name = t('اكتب الاسم بالحروف.', 'Enter a name using letters.')
    else if ((online || activity === 'camp') && name.split(/\s+/).filter(s => letter.test(s)).length < 3)
      errors.name = t('اكتب الاسم الثلاثي.', 'Enter the three parts of the name.')
    const age = years(form, activity, now)
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      if (online) errors.birth = t('اكتب تاريخ ميلاد صحيحًا مثل 15/04/2017 أو 15042017.', 'Enter a valid birth date like 15/04/2017 or 15042017.')
      else errors.age = t('اكتب العمر بالسنوات الكاملة.', 'Enter the age in whole years.')
    } else if (activity === 'nursery' && (age < 2 || age > 5)) {
      errors.age = t('تستقبل الحضانة الأطفال من سنتين إلى 5 سنوات.', 'The nursery accepts children aged 2 to 5.')
    } else if (activity === 'camp' && (age < 7 || age > 12)) {
      errors.age = t('برنامج صراط للأطفال من 7 إلى 12 سنة.', 'Sirat is for children aged 7 to 12.')
    }
    if ((age < 18 || form.guardian.trim()) && !letter.test(form.guardian)) {
      errors.guardian = t('اكتب اسم ولي الأمر.', 'Enter the guardian’s name.')
    }
    const phone = cleanPhone(form.phone)
    if (online ? !/^\+?[1-9]\d{7,14}$/.test(phone) : !/^(?:\+[1-9]\d{6,14}|\d{7,15})$/.test(phone)) {
      errors.phone = online
        ? t('أضف كود البلد قبل رقم واتساب، مثل ‎+20 لمصر.', 'Include a country code, such as +20 for Egypt.')
        : t('اكتب رقم هاتف صحيحًا من 7 إلى 15 رقمًا.', 'Enter a valid phone number with 7 to 15 digits.')
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(form.email.trim()))
      errors.email = t('راجع البريد الإلكتروني أو اتركه فارغًا.', 'Check the email address or leave it blank.')
    if (online && !form.residence.trim()) errors.residence = t('اكتب المدينة والبلد.', 'Enter a city and country.')
  }
  if (stage === 'options') {
    if (online && !form.teacher) errors.teacher = t('اختر معلّمًا أو معلّمة.', 'Choose a male or female teacher.')
    if (online && form.sponsorship.trim() && !/^0*[1-9]\d*$/.test(digits(form.sponsorship.trim())))
      errors.sponsorship = t('اكتب عددًا صحيحًا موجبًا أو اتركه فارغًا.', 'Enter a positive whole number or leave this blank.')
    if (hasExperience(activity, intent) && !form.previous) errors.previous = t('اختر نعم أو لا.', 'Select yes or no.')
    if (activity === 'camp' && form.track !== 'boys' && form.track !== 'girls')
      errors.track = t('اختر برنامج الأولاد أو البنات.', 'Choose the boys’ or girls’ programme.')
    if (activity === 'course' && form.track !== 'sahab' && form.track !== 'youth')
      errors.track = t('اختر الكورس الذي يهمك.', 'Choose a course of interest.')
    if (hasSchedule(activity, intent) && form.schedule === 'choose') {
      if (!form.days.length || !form.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6))
        errors.days = t('اختر يومًا واحدًا على الأقل أو اطلب مواعيد أخرى.', 'Choose at least one day or ask for other times.')
      if (!preferredTime(form.time)) errors.time = t('اكتب الوقت من 00:00 إلى 23:59 مثل 17:30 أو 1730.', 'Use a time from 00:00 to 23:59, like 17:30 or 1730.')
    }
  }
  const textFields: (keyof Application)[] = []
  if (stage === 'student') {
    textFields.push('name','guardian','email')
    if (online) textFields.push('residence')
  } else if (stage === 'options') {
    textFields.push('notes')
    if (online || activity === 'onsite' || activity === 'football') textFields.push('level')
  }
  for (const field of textFields) {
    if (unsupported.test(String(form[field]))) errors[field] = t('أعد كتابة النص دون التنسيق المنسوخ.', 'Retype this without pasted formatting.')
  }
  if (stage === 'review' && !form.agreed) errors.agreed = t('أكّد مراجعة الطلب والشروط أولًا.', 'Confirm that you reviewed the application and terms.')
  return errors
}

export function firstIncomplete(form: Application, activity: Activity, intent: Intent, t: T, now = today()): Stage {
  for (const step of ['student', 'options'] as const) {
    if (Object.keys(validate(form, activity, intent, step, t, now)).length) return step
  }
  return 'review'
}

export function branchFor(t: T, activity: Activity, branch: Branch) {
  if (activity === 'online') return t('أونلاين', 'Online')
  if (activity === 'course') return ''
  return branchName(t, activity === 'onsite' ? branch : 'first')
}

export function registrationFields(form: Application, activity: Activity, intent: Intent, t: T, now = today()) {
  const isOnline = activity === 'online'
  const canChoose = hasSchedule(activity, intent)
  const scheduled = canChoose && form.schedule === 'choose'
  const extra: Record<string, string> = {[t('نوع الطلب', 'Request')]: intentName(t, intent, activity)}
  if (isOnline) {
    extra[t('تاريخ الميلاد', 'Date of birth')] = birthDate(form.birth)
    extra[t('محل الإقامة', 'Residence')] = form.residence.trim()
    extra[t('المعلّم', 'Teacher')] = form.teacher === 'male' ? t('معلّم', 'Male') : t('معلّمة', 'Female')
    if (intent === 'join' && (form.period === 'month' || form.period === 'half'))
      extra[t('مدة الاشتراك المفضّلة', 'Preferred subscription')] = form.period === 'month'
        ? t('شهر كامل', 'Full month') : t('نصف شهر', 'Half month')
    if (form.sponsorship.trim()) extra[t('عدد الطلاب للكفالة', 'Students to sponsor')] = digits(form.sponsorship.trim()).replace(/^0+/, '')
  }
  if (hasExperience(activity, intent))
    extra[t('خبرة سابقة', 'Previous experience')] = form.previous === 'yes' ? t('نعم', 'Yes') : t('لا', 'No')
  if ((activity === 'camp' || activity === 'course') && form.track)
    extra[t('البرنامج', 'Programme')] = tracks(t)[form.track]
  if (canChoose && !scheduled) extra[t('المواعيد','Schedule')] = t('أرغب في مواعيد أخرى من الإدارة.', 'Please contact me about other times.')
  return {
    activity, name: form.name.trim(), age: years(form, activity, now), phone: cleanPhone(form.phone),
    email: form.email.trim(), guardian: form.guardian.trim(), branch: branchFor(a => a, activity, form.branch),
    level: ['online','onsite','football'].includes(activity) ? form.level.trim() : '',
    notes: form.notes.trim(), preferredTime: scheduled ? preferredTime(form.time) : '',
    preferredDays: scheduled ? [...new Set(form.days)].sort().map(day => dayNames(t)[day]) : [],
    extra,
  }
}

const termsLabel = ['مراجعة الشروط','Terms reviewed'] as const

// The agreement is a live checkbox on the form. A previous attempt's
// confirmation belongs on its receipt, not next to an unchecked box.
export function retryFields(request: Registration) {
  const extra = {...request.extra}
  for (const label of termsLabel) delete extra[label]
  return {...request, extra}
}

export function reviewRows(fields: ReturnType<typeof registrationFields>, t: T): Fact[] {
  const rows: Fact[] = [
    [t('الاسم', 'Name'), fields.name], [t('العمر', 'Age'), String(fields.age)],
    [t('ولي الأمر', 'Guardian'), fields.guardian],
    [fields.activity === 'online' ? t('واتساب', 'WhatsApp') : t('الهاتف أو واتساب', 'Phone or WhatsApp'), fields.phone],
    [t('البريد الإلكتروني', 'Email'), fields.email], [t('الفرع', 'Branch'), branchLabel(t, fields.branch)],
    ...Object.entries(fields.extra), [t('المستوى', 'Level'), fields.level],
    [t('الأيام المناسبة', 'Preferred days'), fields.preferredDays.join(t('، ', ', '))],
    [t('الوقت بتوقيت القاهرة', 'Time in Cairo'), fields.preferredTime], [t('ملاحظات', 'Notes'), fields.notes],
  ]
  return rows.filter(([,value]) => !!value)
}

export function buildRegistration(form: Application, activity: Activity, intent: Intent, t: T, now = today()): Registration | undefined {
  if (!form.agreed || !intents[activity].includes(intent) || firstIncomplete(form, activity, intent, t, now) !== 'review') return
  const fields = registrationFields(form, activity, intent, t, now)
  return {
    ...fields,
    id: uid('application'), status: 'pending', createdAt: new Date().toISOString(),
    // The office displays these values directly in the family's selected language.
    extra: {...fields.extra, [t(...termsLabel)]: t('نعم', 'Yes')},
  }
}
