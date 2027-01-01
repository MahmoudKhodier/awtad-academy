import React, {useState} from 'react'
import {Platform} from 'react-native'
import {ArrowDownToLine, ChartColumn, CircleDollarSign, Copy, CreditCard, Plus, Printer, ReceiptText, Repeat, Share2, UsersRound, Wallet} from 'lucide-react-native'
import {setStringAsync} from 'expo-clipboard'
import type {Entry, T} from '../core/types'
import {digits, parseDate, today} from '../core/time'
import {accents, Button, c, Card, Empty, Field, Row, Section, Split, Stack, Tile, Txt} from '../ui'
import {AmountField, amountError, Cancel, Confirm, CurrencyPicker, Detail, ListRow, Meta, MonthPicker,
  personLabel, ReviewChanged, SaveError, Status, useCurrentView, useFinance, useRecord, useReview, useViewState} from './common'
import {create, currentMonth, decide, edit, issueText, monthTotals, newest, optional, prepare,
  receiptAmount, sameEntry, statement, summaryLines, type Totals} from './model'
import {decimal, minorUnits, money, type Currency} from './money'
import {Methods} from './methods'
import {monthlyBudget, validMonth} from './policy'
import {printSummary} from './print'
import {Templates} from '../payops/Recurring'
import {Exchange, QuoteNote, Statistics} from '../payops/Reports'

type Action = 'expense'|'income'|'budget'
function actionLabel(action:Action,t:T) {
  return action==='expense' ? t('تسجيل مصروف','Record expense') :
    action==='income' ? t('تسجيل إيراد آخر','Record other income') : t('ميزانية الشهر','Monthly budget')
}

function LedgerForm({action,month,currency,close,old}: {
  action:Action; month:string; currency:Currency; close:(nextMonth?:string)=>void; old?:Entry
}) {
  const {actor,data,t} = useFinance()
  const {id,busy,submit,setError,error,canAct,transition} = useRecord()
  const budget = action==='budget'
  const firstDate = month===currentMonth() ? today() : month+'-01'
  const [date,setDate] = useState(firstDate)
  const [category,setCategory] = useState('')
  const [method,setMethod] = useState('')
  const [amount,setAmount] = useState(old ? decimal(old.fields.amount) : '')
  const [note,setNote] = useState(old?.fields.note ?? '')
  const [preview,setPreview,changed] = useReview<Entry>()
  const current = budget ? monthlyBudget(data.entries,month,currency) : undefined
  const conflictingBudget = budget && !sameEntry(old,current)
  const dirty = !!(category || method || date!==firstDate || amount!==(old?decimal(old.fields.amount):'') || note!==(old?.fields.note ?? ''))
  function review() {
    if (!canAct()) return
    if (!budget && (!parseDate(date) || !validMonth(date.slice(0,7)) || date>today()))
      return setError(t('اختر تاريخًا صحيحًا لا يتجاوز اليوم. مثال 2026-05-01.', 'Enter a real date up to today in YYYY-MM-DD format.'))
    if (!budget && !category.trim()) return setError(t('اكتب اسم البند.', 'Enter a category.'))
    const minor = minorUnits(amount)
    if (!minor) return setError(amountError(t))
    const fields = {month:budget?month:date.slice(0,7), currency, amount:minor, ...optional('note',note)}
    const entry = budget ? old ? edit(old,fields) : create(id,actor,'budget',fields) :
      create(id,actor,'expense',{...fields,direction:action,category:category.trim(),date,status:'posted',...optional('method',method)})
    const {issue} = prepare(actor,data,entry,old)
    if (issue) return setError(issueText(issue,t))
    setError('')
    transition(()=>setPreview(entry))
  }
  // Render only the immutable record the user is about to submit.
  if (preview && !conflictingBudget) return <Card>
    <Section title={actionLabel(action,t)} subtitle={budget?preview.fields.month:preview.fields.date}/>
    {!budget && <Detail title={t('البند','Category')}>{preview.fields.category}</Detail>}
    {!!preview.fields.method && <Detail title={t('طريقة الدفع','Payment method')}>{preview.fields.method}</Detail>}
    {!!preview.fields.note && <Detail title={t('الوصف','Description')}>{preview.fields.note}</Detail>}
    {old && <Detail title={t('الميزانية السابقة','Previous budget')}>{money(old.fields.amount,currency)}</Detail>}
    <Detail title={t('المبلغ','Amount')} strong>{money(preview.fields.amount,preview.fields.currency)}</Detail>
    <SaveError text={error}/>
    <Row wrap>
      <Button label={budget?t('حفظ الميزانية','Save budget'):t('حفظ القيد','Save entry')} disabled={busy}
        onPress={async()=>{if (await submit(preview,t('تم الحفظ','Record saved'),old)) close(preview.fields.month)}}/>
      <Button label={t('تعديل','Edit')} variant="outline" disabled={busy} onPress={()=>transition(()=>{setPreview(undefined);setError('')})}/>
    </Row>
  </Card>
  return <Card>
    <Section title={actionLabel(action,t)} subtitle={budget ? month+' · '+t('حدّ المصروفات شاملاً الرواتب المعتمدة.',
      'Spending limit including approved salaries.') : action==='expense'?t('لا تُعد إدخال الرواتب المعتمدة.', 'Exclude approved payroll.') :
      t('تُحتسب الإيصالات المعتمدة تلقائيًا. لا تسجّلها مرة أخرى.', 'Approved receipts already count as income. Leave them out here.')}/>
    {changed && <ReviewChanged/>}
    {!budget && <Split>
      <Field label={t('التاريخ','Date')} value={date} maxLength={10} placeholder="YYYY-MM-DD"
        style={{writingDirection:'ltr'}} onChangeText={s=>{if (canAct()) setDate(digits(s))}}/>
      <Field label={t('البند','Category')} value={category} onChangeText={s=>{if (canAct()) setCategory(s)}} maxLength={100}/>
    </Split>}
    <Split>
      <AmountField value={amount} change={s=>{if (canAct()) setAmount(s)}} currency={currency}/>
      {!budget && <Field label={t('طريقة الدفع (اختياري)','Payment method (optional)')} value={method} maxLength={60} onChangeText={s=>{if (canAct()) setMethod(s)}}/>}
    </Split>
    <Field label={t('الوصف (اختياري)','Description (optional)')} value={note} onChangeText={s=>{if (canAct()) setNote(s)}} maxLength={500}/>
    {conflictingBudget && <Stack gap={8}>
      <Detail title={t('الميزانية المسجّلة حاليًا','Current saved budget')} strong>
        {current ? money(current.fields.amount,currency) : t('لم تُحدَّد','Not set')}
      </Detail>
      <Button label={t('تجاهل المسودة وعرض الميزانية الحالية','Discard draft and view current budget')}
        disabled={busy} onPress={()=>close(month)}/>
    </Stack>}
    <SaveError text={error}/>
    <Row wrap>
      <Button label={budget?t('مراجعة الميزانية','Review budget'):t('مراجعة القيد','Review entry')} disabled={busy || conflictingBudget} onPress={review}/>
      <Cancel dirty={dirty} close={()=>transition(()=>close())}/>
    </Row>
  </Card>
}

function ManualRow({entry}: {entry:Entry}) {
  const {actor,t} = useFinance()
  const {error,setError,submit,busy,canAct,transition} = useRecord()
  const [editing,show,changed] = useReview<boolean>()
  const [reason, setReason] = useState('')
  const f = entry.fields
  async function reverse() {
    if (!canAct()) return
    if (!reason.trim()) return setError(t('اكتب سبب إلغاء القيد.', 'Enter the reason for voiding this entry.'))
    if (await submit(decide(entry,actor,'void',reason),t('أُلغي القيد وتحدّثت الإجماليات.', 'Entry voided and totals updated.'),entry)) show(false)
  }
  return <ListRow>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Txt weight="medium">{f.category} · {f.date}</Txt>
      <Txt weight="bold">{money(f.amount,f.currency)}</Txt>
      <Status value={f.status}/>
    </Row>
    <Meta>{[f.direction==='income'?t('إيراد آخر','Other income'):t('مصروف','Expense'),f.method,f.note].filter(Boolean).join(' · ')}</Meta>
    {f.templateId && <Meta>{t('من نموذج مصروف شهري','From a monthly expense template')}</Meta>}
    <QuoteNote entry={entry}/>
    {changed && f.status!=='void' && <ReviewChanged/>}
    {f.status==='void' ? <Detail title={t('سبب الإلغاء','Void reason')}>{f.response}</Detail> :
      editing ? <>
        <Field label={t('سبب إلغاء القيد','Reason to void')} maxLength={500} value={reason} onChangeText={s=>{setReason(s);setError('')}}/>
        <SaveError text={error}/>
        <Confirm danger label={t('تأكيد إلغاء القيد','Confirm void')} detail={t('سيبقى القيد في السجل ويُستبعد من الإجماليات.',
          'This record stays on file and will be excluded from totals.')} cancel={()=>transition(()=>show())} onConfirm={reverse}/>
      </> :
        <Row><Button label={t('إلغاء القيد','Void entry')} variant="text" compact disabled={busy} onPress={()=>transition(()=>show(true))}/></Row>}
  </ListRow>
}

function Summary({totals,month}: {totals:Totals;month:string}) {
  const {t,lang,toast} = useFinance()
  const current = useCurrentView()
  const [working,setWorking] = useState(false)
  const [error,setError] = useState('')
  const report = statement(totals,month,t)
  const lines = summaryLines(totals,t)
  // These are the subtotals from the same statement that is copied or printed.
  const highlights = new Map<number,{ink:string;soft:string}>([[4,accents.quran],[7,accents.money],[8,accents.home]])
  const web = Platform.OS==='web'
  const title = web?t('طباعة الملخص','Print summary'):t('مشاركة ملف للطباعة','Share printable file')
  async function deliver(copy:boolean) {
    if (!current()) return
    setWorking(true)
    setError('')
    try {
      if (copy) {
        if (!await setStringAsync(report)) throw new Error('clipboard')
        toast(t('نُسخ الملخص','Summary copied'))
      } else await printSummary(report, lang, title)
    } catch {
      setError(copy ? t('تعذّر النسخ. راجع إذن الحافظة.', 'Could not copy. Check clipboard permission.') :
        t('تعذّرت الطباعة. انسخ الملخص واطبعه من محرر نصوص.', 'Printing unavailable. Copy the summary to a text editor to print it.'))
    } finally {
      setWorking(false)
    }
  }
  return <Card gap={10}>
    <Section title={t('ملخص الشهر','Monthly summary') + ' · ' + '\u2066' + month + '\u2069 · ' + totals.currency}
      subtitle={t('إيصالات معتمدة','Approved receipts') + ' · ' + totals.receiptCount +
        '   /   ' + t('رواتب معتمدة','Approved salaries') + ' · ' + totals.salaryCount}/>
    <Row wrap gap={8} style={{alignItems:'stretch'}}>
      {[...highlights].map(([index,tone])=>{
        const [label,amount] = lines[index]
        return <Stack key={label} gap={2} style={{flexGrow:1,flexBasis:126,minWidth:0,padding:11,borderRadius:12,
          backgroundColor:index===8?tone.ink:tone.soft,justifyContent:'space-between'}}>
          <Txt weight="medium" size={14} color={index===8?c.onSolid:tone.ink}>{label}</Txt>
          <Txt selectable weight="bold" size={18} color={index===8?c.onSolid:tone.ink}>{amount}</Txt>
        </Stack>
      })}
    </Row>
    <Stack gap={0}>
      {lines.map(([name,total],index)=>highlights.has(index)?null:<Stack gap={0} key={name} style={{
        borderTopWidth:index ? 1 : 0,borderTopColor:c.line,paddingVertical:6,minHeight:40,justifyContent:'center',
      }}>
        <Detail title={name} strong={index===10}>{total}</Detail>
      </Stack>)}
    </Stack>
    {totals.remaining!==undefined && totals.remaining<BigInt(0) && <Txt weight="medium" color={c.danger}>
      {t('تجاوزت المصروفات ميزانية الشهر.','Spending exceeds the monthly budget.')}</Txt>}
    <Meta>{t('حسب الشهر المسجّل. لا يشمل سجلات قيد المراجعة أو ملغاة. لا يثبت تحويل أموال.',
      'By recorded month. Pending and voided records are excluded. No transfer is implied.')}</Meta>
    <SaveError text={error}/>
    <Row wrap>
      <Button label={t('نسخ الملخص','Copy summary')} icon={Copy} variant="outline" onPress={()=>deliver(true)} disabled={working}/>
      <Button label={title} icon={web?Printer:Share2} variant="outline" onPress={()=>deliver(false)} disabled={working}/>
    </Row>
  </Card>
}

export function Ledger() {
  const {data,t,go,lang,route} = useFinance()
  const [month,setMonth] = useViewState(currentMonth)
  const [currency,setCurrency] = useViewState<Currency>('EGP')
  const [form,open] = useViewState<{action:Action; old?:Entry}|undefined>(undefined)
  const [methods,setMethods] = useViewState(route.sub==='methods')
  const [tool,openTool] = useViewState<string|undefined>(route.sub)
  const [limit,show] = useState(20)
  const rows = data.entries.filter(e=>e.fields.month===month && e.fields.currency===currency)
  const budget = monthlyBudget(rows,month,currency)
  const recorded = rows.filter(e=>e.kind==='expense' || ((e.kind==='receipt' || e.kind==='salary') &&
      e.fields.status==='approved')).sort(newest)
  const totals = monthTotals(rows,month,currency)
  const valid = validMonth(month)
  const reports = {month,changeMonth:setMonth,close:()=>openTool(undefined)}
  if (tool==='templates') return <Templates {...reports} currency={currency} changeCurrency={setCurrency}/>
  if (tool==='statistics') return <Statistics {...reports}/>
  if (tool==='exchange') return <Exchange {...reports}/>
  if (methods) return <Methods close={()=>setMethods(false)}/>
  if (form) return <LedgerForm {...form} month={month} currency={currency}
    close={next=>{if (next) setMonth(next); open(undefined)}}/>
  return <Stack>
    <Card>
      <Section title={t('الإيرادات والمصروفات','Income and expenses')}
        subtitle={t('تُعرض كل عملة وحدها دون تحويل.', 'Each currency is reported separately.')}/>
      <Row wrap gap={16} style={{alignItems:'flex-start'}}>
        <Stack style={{flexBasis:490,flexGrow:1,flexShrink:1}}><MonthPicker inline month={month} change={setMonth}/></Stack>
        <Stack style={{flexBasis:320,flexGrow:1,flexShrink:1}}><CurrencyPicker currency={currency} change={setCurrency}/></Stack>
      </Row>
      <Row wrap gap={8} style={{borderTopWidth:1,borderTopColor:c.line,paddingTop:14}}>
        <Button icon={Plus} label={actionLabel('expense',t)} disabled={!valid} onPress={()=>open({action:'expense'})}/>
        <Button icon={ArrowDownToLine} label={actionLabel('income',t)} variant="soft" disabled={!valid} onPress={()=>open({action:'income'})}/>
        <Button icon={Wallet} label={budget?t('تعديل الميزانية','Edit budget'):t('تحديد الميزانية','Set budget')} variant="outline" accent="home"
          disabled={!valid} onPress={()=>open({action:'budget',old:budget})}/>
      </Row>
      {!!budget?.fields.note && <Detail title={t('ملاحظة الميزانية','Budget note')}>{budget.fields.note}</Detail>}
    </Card>
    <Split at={1120} ratio={1.3}>
      {valid && <Summary key={month+currency} totals={totals} month={month}/>}
      <Stack>
        {valid && <Card>
          <Section title={t('سجل الشهر','Monthly records')} subtitle={'\u2066'+month+'\u2069 · '+currency}/>
          <Row wrap>
            <Button icon={ReceiptText} label={t('مراجعة الإيصالات','Review receipts')} variant="soft" compact onPress={()=>go('payments')}/>
            <Button icon={UsersRound} label={t('سجل الرواتب','Salary records')} variant="soft" accent="people" compact onPress={()=>go('payroll')}/>
          </Row>
          {!recorded.length && <Empty title={t('لا توجد قيود لهذه العملة والشهر','No entries for this month and currency')}/>}
          {recorded.slice(0,limit).map(e=>e.kind==='expense'?<ManualRow key={e.id} entry={e}/> :
            <ListRow key={e.id}><Detail title={e.kind==='salary' ?
              t('راتب','Salary')+' · '+personLabel(data.people.find(p=>p.id===e.staffId),lang) :
              t('إيصال','Receipt')+' · '+personLabel(data.students.find(s=>s.id===e.studentId),lang)}>
              {money(e.kind==='receipt'?receiptAmount(e.fields):e.fields.amount,currency)}</Detail><QuoteNote entry={e}/></ListRow>)}
          {recorded.length>limit && <Button label={t('عرض المزيد','Show more')} variant="soft" onPress={()=>show(limit+20)}/>}
        </Card>}
        <Card gap={2}>
          <Section title={t('أدوات المالية','Finance tools')}/>
          <Tile icon={ChartColumn} title={t('إحصائيات المالك الشهرية','Monthly owner statistics')} accent="reports" onPress={()=>openTool('statistics')}/>
          <Tile icon={Repeat} title={t('المصروفات المتكرّرة','Recurring expenses')} accent="money" onPress={()=>openTool('templates')}/>
          <Tile icon={CircleDollarSign} title={t('سعر الدولار','USD exchange rate')} accent="money" onPress={()=>openTool('exchange')}/>
          <Tile icon={CreditCard} title={t('طرق الدفع','Payment methods')} accent="services" onPress={()=>setMethods(true)}/>
        </Card>
      </Stack>
    </Split>
  </Stack>
}
