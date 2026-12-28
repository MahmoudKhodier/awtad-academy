import React, { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react-native'
import type { Entry, Lang, ScreenProps, T } from '../core/types'
import { clockAt, digits, uid } from '../core/time'
import { Button, c, Choice, Field, Line, NoticeBox, Row, Stack, Tag, Txt } from '../ui'
import { currencies, minorUnits, money, type Currency } from './money'
import { currentMonth, issueText, prepare, shiftMonth } from './model'
import { validMonth } from './policy'

export type FinanceProps = ScreenProps & {
  snapshot?:symbol
  viewCurrent?:()=>boolean
  viewEpoch?:React.MutableRefObject<number>
  receiptReply?:{id:string; text:string}
  replyOpened?:()=>void
}
export const FinanceContext = createContext<FinanceProps | null>(null)
export function useFinance() {
  const props = useContext(FinanceContext)
  if (!props) throw new Error('Missing FinanceScreen')
  return props
}

function useSnapshot() {
  const {snapshot,data} = useFinance()
  return snapshot ?? data.revision
}

// Invalidate confirmations synchronously during render, without clearing the underlying form.
export function useReview<T>() {
  const at = useSnapshot()
  const [review,set] = useState<{at:typeof at; value:T}>()
  const changed = !!review && review.at !== at
  const stage = (value?:T) => set(value===undefined ? undefined : {at,value})
  return [changed ? undefined : review?.value, stage, changed] as const
}

export function ReviewChanged() {
  const {t} = useFinance()
  return <NoticeBox text={t('تغيّرت البيانات. راجع التفاصيل الحالية قبل التأكيد.',
    'Records changed. Review the current details before confirming.')}/>
}

// A queued press from a previous snapshot or a signed-out screen must have no effect.
// A new list, filter or currency can replace a review before React unmounts
// it. Invalidate its handlers now, and capture the new epoch on the next render.
export function useViewState<T>(initial:T|(()=>T)) {
  const {viewEpoch} = useFinance()
  const [value,set] = useState(initial)
  function change(next:T) {
    if (Object.is(next,value)) return
    // Related filters and the editor can change together in the same event.
    if (viewEpoch) viewEpoch.current++
    set(next)
  }
  return [value,change] as const
}

export function useCurrentView() {
  const {viewCurrent,viewEpoch} = useFinance()
  const epoch = viewEpoch?.current
  const at = useSnapshot()
  const current = useRef<typeof at|null>(at)
  useLayoutEffect(()=>{
    current.current = at
    return ()=>{current.current=null}
  },[at])
  return ()=>current.current===at && viewEpoch?.current===epoch && (!viewCurrent || viewCurrent())
}

export function useRecord() {
  const {t, actor, data, busy, toast, save} = useFinance()
  const current = useCurrentView()
  const [error, setError] = useReview<string>()
  // Reuse a draft ID across retries, even after a lost HTTP response.
  const [id] = useState(() => uid('fin'))
  const lock = useRef(false)
  // A decision also expires when its form changes, even if the underlying
  // school revision is still the same (Back, Edit, or a different decision).
  const action = Symbol('current submission')
  const active = useRef<symbol|null>(action)
  useLayoutEffect(()=>{
    active.current = action
    return ()=>{ active.current = null }
  },[action])
  const canAct = () => !busy && !lock.current && active.current===action && current()
  // React can batch Back/Edit with a queued confirmation. Retire this render
  // before scheduling a change of stage, not after the next layout effect.
  function transition(change:()=>void) {
    if (!canAct()) return
    active.current = null
    change()
  }
  async function submit(entry: Entry, message: string, old?: Entry) {
    if (!canAct()) return false
    const result = prepare(actor, data, entry, old)
    if (!result.changes) {
      setError(issueText(result.issue,t))
      return false
    }
    lock.current = true
    setError('')
    try {
      if (await save(result.changes)) {
        if (active.current===action) active.current = null
        toast(message)
        return true
      }
      setError(t('لم يتأكد الحفظ. راجع التنبيه وحاول مجددًا.', 'Save unconfirmed. Check the notice and try again.'))
    } catch {
      setError(t('تعذّر الحفظ. راجع الاتصال وأعد المحاولة.', 'Save failed. Check your connection and retry.'))
    } finally {
      lock.current = false
    }
    return false
  }
  return {id, error:error ?? '', setError, submit, busy, canAct, transition}
}

export function personLabel(p: {name: string; nameEn: string} | undefined, lang: Lang) {
  return p ? (lang === 'en' && p.nameEn || p.name) : '—'
}
export function stamp(instant: string) {
  const {date,time} = clockAt(new Date(instant))
  return date + ' · ' + time
}
export function Meta({children}: {children: ReactNode}) {
  return <Txt color={c.muted} size={14}>{children}</Txt>
}
export function Detail({title, children, strong}: {title: string; children: ReactNode; strong?: boolean}) {
  return <Row wrap gap={6} style={{justifyContent:'space-between'}}>
    <Txt color={strong ? c.forest : c.muted} weight={strong ? 'bold' : 'regular'} size={15}>{title}</Txt>
    <Txt weight={strong ? 'bold' : 'medium'} size={strong ? 18 : 15} selectable>{children}</Txt>
  </Row>
}

export function Status({value}: {value: string}) {
  const {t} = useFinance()
  switch (value) {
    case 'pending': return <Tag tone="amber" label={t('قيد المراجعة','Pending review')}/>
    case 'approved': return <Tag label={t('معتمد','Approved')}/>
    case 'rejected': return <Tag label={t('مرفوض','Rejected')} tone="red"/>
    case 'cancelled': case 'void': return <Tag label={t('ملغى','Voided')} tone="gray"/>
    default: return null
  }
}

export function MonthPicker({month, change, label, inline=false}: {month: string; change:(s:string)=>void; label?:string; inline?:boolean}) {
  const {t,lang} = useFinance()
  const valid = validMonth(month)
  const input = <Field label={label ?? t('الشهر','Month')} value={month} onChangeText={value=>change(digits(value))}
      placeholder={currentMonth()} style={{writingDirection:'ltr',textAlign:'center'}} maxLength={7}
      error={valid ? undefined : t('اكتب السنة ثم الشهر مثل 2026-05','Use year and month, e.g. 2026-05')}/>
  const navigation = <Row gap={6} wrap style={{maxWidth:'100%'}}>
      <Button label={t('السابق','Previous')} icon={lang==='ar'?ChevronRight:ChevronLeft} variant="outline"
        compact disabled={!valid || month==='1000-01'} onPress={()=>change(shiftMonth(month,-1))}/>
      <Button label={t('هذا الشهر','This month')} variant="text" compact onPress={()=>change(currentMonth())}/>
      <Button label={t('التالي','Next')} trailing={lang==='ar'?ChevronLeft:ChevronRight} variant="outline"
        compact disabled={!valid || month==='9999-12'} onPress={()=>change(shiftMonth(month,1))}/>
    </Row>
  return inline ? <Row wrap gap={12} style={{alignItems:'flex-end'}}>
    <Stack style={{flexGrow:1,flexBasis:144,maxWidth:220}}>{input}</Stack>
    {navigation}
  </Row> : <Stack gap={8}>{input}{navigation}</Stack>
}

export function CurrencyPicker({currency, change}: {currency: Currency; change:(c:Currency)=>void}) {
  const {t} = useFinance()
  return <Stack gap={6}>
    <Txt color={c.forest} weight="medium" size={15}>{t('العملة','Currency')}</Txt>
    <Row wrap>{currencies.map(code => <Choice key={code}
      label={code === 'EGP' ? t('جنيه مصري · EGP','EGP') : t('دولار أمريكي · USD','USD')}
      selected={currency===code} onPress={()=>change(code)}/>)}</Row>
  </Stack>
}
export const amountError = (t:T) => t('اكتب مبلغًا أكبر من صفر وبحد أقصى منزلتين بعد الفاصلة، دون فواصل الآلاف.',
  'Enter a positive amount with up to two decimals and no thousands separators.')
export function AmountField({value, change, currency, label}: {
  value:string; change:(s:string)=>void; currency: Currency; label?: string
}) {
  const {t} = useFinance()
  const amount = minorUnits(value)
  return <Field label={(label ?? t('المبلغ','Amount')) + ' · ' + currency} keyboardType="decimal-pad"
    value={value} onChangeText={change} placeholder="0.00" style={{writingDirection:'ltr',textAlign:'left'}}
    error={value.trim() && !amount ? amountError(t) : undefined} hint={amount && money(amount,currency)}/>
}

export function ListRow({children, highlight=false}: {children:ReactNode; highlight?:boolean}) {
  return <Stack gap={10}>
    <Line/>
    <Stack gap={8} style={highlight ? {backgroundColor:c.pale,borderRadius:12,padding:12} : undefined}>{children}</Stack>
  </Stack>
}
export function SaveError({text}: {text:string}) {
  return text ? <NoticeBox tone="error" text={text}/> : null
}

/** Ask once before abandoning a typed form. */
export function Cancel({close, dirty}: {close:()=>void; dirty:boolean}) {
  const {t,busy} = useFinance()
  const [confirm, ask] = useState(false)
  if (!confirm) return <Button label={t('إلغاء','Cancel')} variant="outline" disabled={busy} onPress={()=>dirty ? ask(true) : close()}/>
  return <Stack gap={8}>
    <Txt>{t('تجاهل البيانات غير المحفوظة؟','Discard your unsaved changes?')}</Txt>
    <Row wrap>
      <Button compact label={t('متابعة التعديل','Keep editing')} variant="soft" onPress={()=>ask(false)}/>
      <Button compact label={t('تجاهل التعديلات','Discard changes')} variant="danger" onPress={close}/>
    </Row>
  </Stack>
}

export function Confirm({label,detail,onConfirm,cancel,danger}: {
  label:string; detail:string; onConfirm:()=>void; cancel:()=>void; danger?:boolean
}) {
  const {t,busy} = useFinance()
  return <Stack gap={10}>
    <Txt weight="medium">{detail}</Txt>
    <Row wrap>
      <Button label={label} variant={danger?'danger':'primary'} icon={Check} onPress={onConfirm} disabled={busy}/>
      <Button label={t('رجوع','Back')} variant="outline" disabled={busy} onPress={cancel}/>
    </Row>
  </Stack>
}
