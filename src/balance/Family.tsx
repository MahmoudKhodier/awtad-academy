import React from 'react'
import type {ScreenProps} from '../core/types'
import {fullDate} from '../core/time'
import {money} from '../finance/money'
import {Stack, Txt, c} from '../ui'
import {pick} from '../ui/palette'
import {openings, type Opening} from './model'

const zero = BigInt(0)
type View = Pick<ScreenProps,'data'|'lang'|'t'>
export function Amount({p,item}:{p:View;item:Opening}) {
  const {t,lang} = p
  const due = item.side==='due'
  return <Stack gap={2}>
    <Txt weight="bold" size={18} color={item.remaining===zero ? c.success : pick('#A6450B','#FFAE6E')}>{item.remaining===zero ?
      t('تمت تسوية الرصيد السابق','Previous balance settled') : (due ? t('متبقٍ من قبل · ','Previously owed · ') : t('رصيد لكم من قبل · ','Previous credit · '))+money(item.remaining,item.currency)}</Txt>
    <Txt size={14} color={c.muted}>{t('الأصل ','Original ')+money(item.amount,item.currency)+t(' بتاريخ ',' on ')+fullDate(item.entry.fields.date,lang)}
      {item.settled>zero ? t('، وسُوّي منه ',', settled ')+money(item.settled,item.currency) : ''}</Txt>
  </Stack>
}

/** Read-only for the family. The office records what it receives. */
export function FamilyBalance({p,studentId}:{p:View;studentId:string}) {
  const items = openings(p.data,studentId).filter(o => o.remaining>zero)
  if (!items.length) return null
  return <Stack gap={8} testID="previous-balance" style={{padding:14,borderRadius:14,backgroundColor:pick('#FFF0D9','#3A2A17')}}>
    <Txt weight="bold">{p.t('رصيد ما قبل التطبيق','Balance from before the app')}</Txt>
    {items.map(o => <Amount key={o.entry.id} p={p} item={o}/>)}
    <Txt size={14}>{p.t('هذا الرصيد منفصل عن رسوم الاشتراك الحالي. للسداد أو الاستفسار راجع الإدارة.','This is separate from current tuition. Contact the office to settle it or ask about it.')}</Txt>
  </Stack>
}
