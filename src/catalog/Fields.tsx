import React, { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Platform, TextInput, View } from 'react-native'
import { setStringAsync } from 'expo-clipboard'
import { Check, Copy } from 'lucide-react-native'
import { Button, Choice, Field, Line, NoticeBox, Row, Split, Stack, Touch, Txt, c, useAccent, useLayout } from '../ui'
import { digits } from '../core/time'
import type { Activity, T } from '../core/types'
import { ageInYears, dayNames, hasExperience, hasSchedule, tracks, type Application, type ApplicationEdit, type Issues } from './application'
import { branchName, describe, type Intent } from './content'
import { accents } from './palette'
import { Openings } from './Openings'
import { useChoiceStyle } from './shared'

// The iOS punctuation keyboard also has a Next key. Digit-only keypads
// elsewhere can use DDMMYYYY and HHMM without typing separators.
const dateTimeKeyboard = Platform.OS === 'ios'
  ? {keyboardType:'numbers-and-punctuation'} as const
  : {inputMode:'numeric'} as const

type Props = {
  demo?: boolean
  openings?: import('./openingsClient').OpeningsRequest
  t: T
  activity: Activity
  intent: Intent
  form: Application
  errors: Issues
  update: (change: ApplicationEdit) => void
}

function Question({label, error, children}: React.PropsWithChildren<{label:string; error?:string}>) {
  return <View style={{gap:8}} {...(Platform.OS === 'web' ? {role:'group', 'aria-label':label} as const : {})}>
    <Txt size={15} color={c.forest} weight="medium">{label}</Txt>
    <Row wrap gap={8} style={{alignItems:'stretch'}}>{children}</Row>
    {error && <Txt color={c.danger} size={14} accessibilityRole="alert">{error}</Txt>}
  </View>
}

export function StudentFields({t, activity, form, errors, update, advance}: Props & {advance:()=>void}) {
  const online = activity === 'online'
  const name = online || activity === 'camp' ? t('اسم الطالب الثلاثي', 'Student’s three-part name')
    : activity === 'football' ? t('اسم اللاعب', 'Player name') : t('اسم الطالب', 'Student name')
  const age = online ? ageInYears(form.birth) : Number(digits(form.age))
  const range = activity === 'nursery' ? t('من سنتين إلى 5 سنوات', 'Ages 2 to 5') : activity === 'camp' ? t('من 7 إلى 12 سنة','Ages 7 to 12') : undefined
  const birthInput = useRef<TextInput>(null), parentInput = useRef<TextInput>(null), phoneInput = useRef<TextInput>(null)
  const emailInput = useRef<TextInput>(null), residenceInput = useRef<TextInput>(null)
  return <Stack>
    <Split ratio={1.35} at={700} gap={16}>
      <Field label={name} value={form.name} onChangeText={value => update({name: value})} maxLength={160}
        autoComplete="off" autoCorrect={false} returnKeyType="next" onSubmitEditing={() => birthInput.current?.focus()} error={errors.name}/>
      {online ?
        <Field ref={birthInput} label={t('تاريخ الميلاد', 'Date of birth')} value={form.birth}
          placeholder="DD/MM/YYYY" maxLength={10} {...dateTimeKeyboard} autoComplete="off"
          style={{writingDirection:'ltr', textAlign:'left'}} hint={age >= 1 && age <= 120
            ? t('العمر بالسنوات · ', 'Age in years · ') + age : t('يوم / شهر / سنة، مثل 15042017', 'Day / month / year, e.g. 15042017')}
          onChangeText={birth => update({birth})} returnKeyType="next" onSubmitEditing={() => parentInput.current?.focus()} error={errors.birth}/>
        : <Field ref={birthInput} label={t('العمر بالسنوات', 'Age in years')} value={form.age}
          keyboardType="numeric" autoComplete="off" maxLength={3} hint={range} onChangeText={value => update({age:value})}
          returnKeyType="next" onSubmitEditing={() => parentInput.current?.focus()} error={errors.age}/>}
    </Split>
    <Split at={700} gap={16}>
      <Field ref={parentInput} label={age >= 18 ? t('ولي الأمر (اختياري)', 'Guardian (optional)') : t('اسم ولي الأمر','Guardian name')}
        value={form.guardian} onChangeText={guardian => update({guardian})} maxLength={160} autoComplete="off" autoCorrect={false}
        returnKeyType="next" onSubmitEditing={() => phoneInput.current?.focus()} error={errors.guardian}/>
      <Field ref={phoneInput} label={online ? t('واتساب مع كود البلد', 'WhatsApp with country code') : t('الهاتف أو واتساب', 'Phone or WhatsApp')}
        keyboardType="phone-pad" value={form.phone} onChangeText={phone => update({phone})} maxLength={32}
        autoComplete="off" returnKeyType="next" onSubmitEditing={() => emailInput.current?.focus()} error={errors.phone}/>
    </Split>
    <Split at={700} gap={16}>
      <Field ref={emailInput} label={t('البريد الإلكتروني (اختياري)', 'Email (optional)')} keyboardType="email-address" autoCapitalize="none"
        autoCorrect={false} autoComplete="off" value={form.email} onChangeText={email => update({email})} maxLength={254}
        returnKeyType="next" onSubmitEditing={online ? () => residenceInput.current?.focus() : advance} error={errors.email}/>
      {online && <Field ref={residenceInput} label={t('محل الإقامة (المدينة والبلد)', 'Residence (city and country)')} value={form.residence}
        maxLength={160} autoComplete="off" onChangeText={residence => update({residence})} returnKeyType="next" onSubmitEditing={advance} error={errors.residence}/>}
    </Split>
  </Stack>
}

function Schedule({t, activity, form, update, errors, demo, openings}: Props) {
  const days = dayNames(t)
  const choose = form.schedule === 'choose'
  const modeStyle = useChoiceStyle(true)
  const dayStyle = useChoiceStyle()
  return <Stack>
    <Question label={t('اختيار المواعيد', 'Scheduling')}>
      <Choice style={modeStyle} label={t('أحدّد موعدًا مفضّلًا', 'Choose a preferred time')} selected={choose} onPress={() => update({schedule:'choose'})}/>
      <Choice style={modeStyle} label={t('أريد مواعيد أخرى من الإدارة', 'Ask the office for other times')} selected={!choose} onPress={() => update({schedule:'ask'})}/>
    </Question>
    {choose && <>
      {activity === 'online' && <Openings t={t} demo={!!demo} openings={openings} form={form} update={update}/>}
      <Question label={t('الأيام المناسبة (يمكن اختيار أكثر من يوم)', 'Preferred days (choose one or more)')} error={errors.days}>
        {[6,0,1,2,3,4,5].map(day => {
          const selected = form.days.includes(day)
          return <Choice key={day} style={dayStyle} selected={selected} label={days[day]} onPress={() => update(current => ({
            days: current.days.includes(day) ? current.days.filter(item => item !== day) : [...current.days, day],
          }))}/>
        })}
      </Question>
      <Field label={t('الوقت المفضّل بتوقيت القاهرة (24 ساعة)', 'Preferred time in Cairo (24-hour clock)')}
        value={form.time} maxLength={5} placeholder="1730 → 17:30" {...dateTimeKeyboard} autoComplete="off"
        style={{textAlign:'left', writingDirection:'ltr'}} onChangeText={time => update({time})} error={errors.time}
        hint={activity === 'football' ? t('التمرين المنتظم يومي السبت والأربعاء. أكّد يوم التجربة مع المدرب.', 'Practice is on Saturdays and Wednesdays. Confirm the trial day with the coach.')
          : t('هذه رغبة فقط، وتؤكد الإدارة الوقت المتاح.', 'The office must confirm availability.')}/>
    </>}
  </Stack>
}

export function OptionFields(props: Props) {
  const {t, activity, intent, form, update, errors} = props
  const choice = useChoiceStyle()
  const courses = tracks(t)
  const choices = activity === 'camp' ? ['boys', 'girls'] as const : ['sahab', 'youth'] as const
  return <Stack>
    {activity === 'onsite' && <>
      <Question label={t('الفرع المطلوب', 'Preferred branch')}>
        {(['first','fifth'] as const).map(branch => <Choice key={branch} style={choice} label={branchName(t, branch)}
          selected={form.branch === branch} onPress={() => update({branch})}/>)}
      </Question>
      <Txt size={14} color={c.muted}>{describe(t, activity, form.branch).fee}</Txt>
    </>}
    {activity === 'online' && <>
      <Question label={t('أرغب في الدراسة مع', 'Teacher preference')} error={errors.teacher}>
        <Choice style={choice} label={t('معلّم', 'Male teacher')} selected={form.teacher === 'male'} onPress={() => update({teacher:'male'})}/>
        <Choice style={choice} label={t('معلّمة', 'Female teacher')} selected={form.teacher === 'female'} onPress={() => update({teacher:'female'})}/>
      </Question>
      {intent === 'join' && <Question label={t('مدة الاشتراك المفضّلة (اختياري)', 'Preferred subscription (optional)')}>
        <Choice style={choice} label={t('شهر كامل', 'Full month')} selected={form.period === 'month'} onPress={() => update({period:'month'})}/>
        <Choice style={choice} label={t('نصف شهر', 'Half month')} selected={form.period === 'half'} onPress={() => update({period:'half'})}/>
        <Choice style={choice} label={t('أقرّر لاحقًا', 'Decide later')} selected={!form.period} onPress={() => update({period:''})}/>
      </Question>}
      {intent === 'join' && <Txt size={14} color={c.muted}>{t('يُدفع اشتراك الشهر مقدمًا في أوله. يتجدّد الاشتراك دون خصم تلقائي. أكّد تاريخ سداد النصف شهر مع الإدارة.',
        'Monthly fees are due in advance on the first. Renewal does not charge you automatically. Confirm half-month dates with the office.')}</Txt>}
      <Field label={t('عدد الطلاب الذين أرغب في كفالتهم (اختياري)', 'Students I would like to sponsor (optional)')}
        hint={t('تسجيل رغبة فقط، دون أي خصم أو التزام بالدفع.', 'Express interest only. No charge or commitment.')}
        value={form.sponsorship} keyboardType="numeric" autoComplete="off" maxLength={6} onChangeText={sponsorship => update({sponsorship})} error={errors.sponsorship}/>
    </>}
    {(activity === 'course' || activity === 'camp') && <Question
      label={activity === 'camp' ? t('برنامج صراط', 'Sirat track') : t('الكورس الذي يهمّني', 'Course of interest')} error={errors.track}>
      {choices.map(track => <Choice key={track} style={choice} label={courses[track]} selected={form.track === track} onPress={() => update({track})}/>)}
    </Question>}
    {activity === 'nursery' && <NoticeBox text={t('الحضانة في التجمع الأول، من الأحد للخميس من 8 صباحًا إلى 3 عصرًا. اكتب استفسارك أدناه.',
      'The nursery is in First Settlement, Sunday to Thursday, 8 am to 3 pm. Add any questions below.')}/>}
    {hasExperience(activity, intent) && <Question label={activity === 'football'
      ? t('هل سبق له اللعب في نادٍ أو أكاديمية؟', 'Played for a club or academy before?')
      : t('هل سبق للطالب دراسة القرآن؟', 'Has the student studied Quran before?')} error={errors.previous}>
      <Choice style={choice} label={t('نعم', 'Yes')} selected={form.previous === 'yes'} onPress={() => update({previous:'yes'})}/>
      <Choice style={choice} label={t('لا', 'No')} selected={form.previous === 'no'} onPress={() => update({previous:'no'})}/>
    </Question>}
    {(activity === 'online' || activity === 'onsite' || activity === 'football') && <Field label={t('المستوى الحالي (اختياري)', 'Current level (optional)')}
      maxLength={160} autoComplete="off" value={form.level} onChangeText={level => update({level})} error={errors.level}/>}
    {hasSchedule(activity, intent) && <><Line/><Schedule {...props}/></>}
    <Field label={t('ملاحظات أو أسئلة (اختياري)', 'Notes or questions (optional)')} value={form.notes}
      onChangeText={notes => update({notes})} multiline autoComplete="off" maxLength={4000} error={errors.notes} hint={t('لا تُدخل أي رموز دخول أو بيانات دفع.', 'Leave out sign-in codes and payment details.')}/>
  </Stack>
}

export function Confirmation({label, checked, onChange, error, disabled, testID}: {
  label:string; checked:boolean; onChange:()=>void; error?:string; disabled:boolean; testID?:string
}) {
  const {dir} = useLayout()
  const tone = useAccent()
  return <Stack gap={6}>
    <Touch testID={testID} accessibilityRole="checkbox" accessibilityState={{checked,disabled}} accessibilityLabel={label} onPress={onChange} disabled={disabled}
      style={{flexDirection:dir, alignItems:'center', gap:12, padding:13, minHeight:48, borderWidth:1,
        borderColor:error ? c.danger : checked ? tone.solid : c.line, borderRadius:14, backgroundColor: checked ? tone.soft : c.white}}>
      <View style={{height:22,width:22,borderRadius:6,alignItems:'center',justifyContent:'center',borderWidth:1.5,
        backgroundColor:checked ? tone.solid : c.white, borderColor: checked ? tone.solid : c.muted}}>
        {checked && <Check size={17} color={c.onSolid} strokeWidth={3}/>}
      </View>
      <Txt weight="medium" size={15} style={{flex:1}}>{label}</Txt>
    </Touch>
    {error && <Txt color={c.danger} size={14} accessibilityRole="alert">{error}</Txt>}
  </Stack>
}

export function CopyValue({title, label, value, success, manual, money = false}: {
  title: string; label: string; value: string; success: string; manual: string; money?: boolean
}) {
  const [status, setStatus] = useState<'copying' | 'copied' | 'manual'>()
  const feedback = status === 'copied' ? success : status === 'manual' ? manual : ''
  useEffect(() => {
    if (Platform.OS === 'ios' && feedback) AccessibilityInfo.announceForAccessibility(feedback)
  }, [feedback])
  async function copy() {
    setStatus('copying')
    try {
      if (Platform.OS === 'web') {
        // Expo's legacy web fallback can report success even when the browser refused to copy.
        await navigator.clipboard.writeText(value)
        setStatus('copied')
      } else {
        setStatus(await setStringAsync(value) ? 'copied' : 'manual')
      }
    } catch { setStatus('manual') }
  }
  return <Stack gap={4} style={{padding:14, borderRadius:12, backgroundColor:money ? accents.money.pale : c.pale}}>
    <Row wrap gap={6} style={{justifyContent:'space-between'}}>
      <Txt size={14} color={money ? accents.money.ink : c.muted} weight="medium">{title}</Txt>
      <Button compact variant="outline" icon={Copy} label={label} disabled={status === 'copying'} onPress={copy}/>
    </Row>
    <Txt natural selectable align="left" weight={money ? 'bold' : 'medium'} size={money ? 22 : 16} style={{writingDirection:'ltr'}}>{value}</Txt>
    <Txt accessibilityLiveRegion="polite" size={14} color={status === 'manual' ? c.danger : c.forest}>{feedback}</Txt>
  </Stack>
}

export function RequestReference({reference, t}: {reference:string; t:T}) {
  return <CopyValue value={reference} title={t('مرجع الطلب', 'Request reference')} label={t('نسخ المرجع', 'Copy reference')}
    success={t('تم نسخ المرجع.', 'Reference copied.')}
    manual={t('تعذّر النسخ. حدّد المرجع وانسخه يدويًا.', 'Couldn’t copy. Select the reference and copy it manually.')}/>
}
