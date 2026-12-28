import React, { useLayoutEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react-native'
import { monthName, shiftMonth, today } from '../core/time'
import { flex, join, type P } from '../office/common'
import { Button, Card, Choice, NoticeBox, Row, Stack, Txt, useLayout } from '../ui'
import { tableText } from './model'

export const indigo = '#46459C'
export const tint = '#F0EFFF'
export type RowData = (string|number)[]

export function reportCurrent(p:P) {
  const shell = p as P & {session?:{viewCurrent?:()=>boolean}}
  return !p.busy && shell.session?.viewCurrent?.() !== false
}

export function ReportChoices<K extends string>({options,value,onChange}:{
  options:readonly (readonly [K,string])[];value:K;onChange:(value:K)=>void
}) {
  const {width,fontScale} = useLayout()
  const narrow = width/Math.max(1,fontScale) < 540
  return <Row wrap gap={6} style={{alignItems:'stretch'}}>{options.map(([id,label]) =>
    <Choice key={id} label={label} selected={value === id} onPress={() => onChange(id)}
      style={narrow ? {flexGrow:1,flexBasis:'46%',paddingHorizontal:6} : undefined}/>)}
  </Row>
}

export function Period({p,month,setMonth,annual=false}:{
  p:P;month:string;setMonth:(value:string)=>void;annual?:boolean
}) {
  const {t,lang} = p
  const {width,fontScale} = useLayout()
  const narrow = width/Math.max(1,fontScale) < 540
  const button = narrow ? {flexGrow:1,flexBasis:64,paddingHorizontal:6} : undefined
  const current = today().slice(0,7)
  const label = annual ? month.slice(0,4) : monthName(month,lang)
  const latest = annual ? current.slice(0,4) === month.slice(0,4) : current === month
  const next = shiftMonth(month,annual ? 12 : 1)
  return <Row wrap gap={8}>
    <Txt accessibilityLiveRegion="polite" weight="bold" size={19} color={indigo} style={narrow ? {...flex,flexBasis:'100%'} : flex}>{label}</Txt>
    <Button compact style={button} variant="outline" onPress={() => setMonth(shiftMonth(month,annual ? -12 : -1))}
      disabled={month.slice(0,4) === '0001'} accessibilityLabel={annual ? t('السنة السابقة','Previous year') : t('الشهر السابق','Previous month')}
      label={narrow ? t(annual ? 'السابقة' : 'السابق','Previous') : annual ? t('السنة السابقة','Previous year') : t('الشهر السابق','Previous month')}/>
    <Button compact style={button} variant="soft" disabled={latest} onPress={() => setMonth(current)}
      accessibilityLabel={annual ? t('هذه السنة','This year') : t('هذا الشهر','This month')}
      label={narrow ? t(annual ? 'الحالية' : 'الحالي','Current') : annual ? t('هذه السنة','This year') : t('هذا الشهر','This month')}/>
    <Button compact style={button} variant="outline" disabled={latest} onPress={() => setMonth(next > current ? current : next)}
      accessibilityLabel={annual ? t('السنة التالية','Next year') : t('الشهر التالي','Next month')}
      label={narrow ? t(annual ? 'التالية' : 'التالي','Next') : annual ? t('السنة التالية','Next year') : t('الشهر التالي','Next month')}/>
  </Row>
}

export function Summary({items}:{items:[string,string|number][]}) {
  const {width,fontScale} = useLayout()
  const narrow = width/Math.max(fontScale,1) < 640
  const basis = narrow ? items.length === 3 && fontScale <= 1 ? '30%' : '45%' : 120
  return <Row wrap gap={narrow ? 8 : 12} style={{backgroundColor:tint,borderRadius:14,padding:narrow ? 12 : 16,alignItems:'flex-start'}}>
    {items.map(([label,value]) => <Stack key={label} style={{...flex,flexBasis:basis}} gap={1}>
      <Txt weight="bold" color={indigo} size={23}>{value}</Txt><Txt size={14}>{label}</Txt>
    </Stack>)}
  </Row>
}

export function CopyText({p,text,label,draft=false}:{p:P;text:string;label:string;draft?:boolean}) {
  const {t} = p
  const [failed,setFailed] = useState(false)
  const latest = useRef<string|undefined>(undefined)
  const copying = useRef(false)
  useLayoutEffect(() => {
    setFailed(false)
    latest.current = text
    return () => {latest.current = undefined}
  },[text])
  async function copy() {
    if (!text || latest.current !== text || copying.current || !reportCurrent(p)) return
    copying.current = true
    try {
      const clipboard = require('expo-clipboard') as typeof import('expo-clipboard')
      const copied = await clipboard.setStringAsync(text)
      if (latest.current !== text) return
      setFailed(!copied)
      if (copied) p.toast(draft ? t('نُسخت المسودة ولم تُرسَل.', 'Draft copied. Nothing sent.') :
        t('نُسخ التقرير.', 'Report copied.'))
    } catch { if (latest.current === text) setFailed(true) }
    finally { copying.current = false }
  }
  return <Stack gap={8}>
    <Row wrap><Button compact icon={Copy} variant="outline" onPress={copy} label={label} disabled={p.busy || !text}/></Row>
    {failed && <NoticeBox tone="error" text={t('تعذّر النسخ. حدّد النص وانسخه يدويًا.', 'Copy failed. Select the text and copy it manually.')}/>}
    {failed && !draft && <Txt selectable size={14}>{text}</Txt>}
  </Stack>
}

export function Export({p,title,rows,label}:{p:P;title:string;rows:RowData[];label?:string}) {
  const {t} = p
  const header = join(p.demo && t('تجربة','Demo'),title,p.actor.branchScope)
  return <CopyText p={p} text={tableText([[header],...rows])}
    label={label ?? t('نسخ التقرير للجدول','Copy report for spreadsheet')}/>
}

export function Restricted({p}:{p:P}) {
  return <Card><NoticeBox text={p.t('التقرير غير متاح لهذا الحساب.', 'This report is unavailable for this account.')}/>
    <Button label={p.t('رجوع','Back')} onPress={p.back}/></Card>
}
