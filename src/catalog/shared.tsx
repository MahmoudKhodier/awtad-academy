import React from 'react'
import { View } from 'react-native'
import { ExternalLink, Mail, MapPin, MessageCircle, Phone, type LucideIcon } from 'lucide-react-native'
import { Button, Line, Row, Stack, Tile, Txt, useLayout, c } from '../ui'
import type { ScreenProps } from '../core/types'
import type { Register } from './drafts'
import type { Fact } from './content'
import { destinations, type LinkId } from './destinations'
import { accents } from './palette'

export type CatalogProps = ScreenProps & {register: Register; routeCurrent?: () => boolean}
export type Page = Pick<CatalogProps, 'lang' | 'go' | 't' | 'route' | 'back' | 'demo'>

// Keep rows stable when the checkmark appears. Long choices need a full row.
export function useChoiceStyle(long = false) {
  const {width,compact,fontScale} = useLayout()
  return compact && {flexBasis:long || width/fontScale < 300 ? '100%' : '46%', flexGrow:1, paddingHorizontal:6} as const
}

export function SymbolBox({icon: Icon, tone}: {icon: LucideIcon; tone?: {ink:string; pale:string}}) {
  return <View style={{height: 42, width: 42, alignItems: 'center', justifyContent: 'center',
    backgroundColor: tone?.pale ?? c.mint, borderRadius: 13}}>
    <Icon color={tone?.ink ?? c.primary} size={21}/>
  </View>
}

export function Articles({rows}: {rows: Fact[]}) {
  return <Stack gap={16}>
    {rows.map(([title, text], index) => <React.Fragment key={index}>
      {index > 0 && <Line/>}
      <Stack gap={4}>
        <Txt heading weight="bold" color={c.forest} size={17}>{title}</Txt>
        <Txt color={c.ink}>{text}</Txt>
      </Stack>
    </React.Fragment>)}
  </Stack>
}

export function Links({p, ids}: {p: Page; ids: LinkId[]}) {
  const directory = destinations(p.t)
  return <Stack gap={0}>
    {ids.map((id, index) => {
      const {title, kind, recipient} = directory[id]
      const Icon = id === 'map' ? MapPin : {phone: Phone, whatsapp: MessageCircle, mail: Mail, link: ExternalLink}[kind]
      const tone = kind === 'link' ? accents.dates : accents.message
      return <React.Fragment key={id}>
        {index > 0 && <Line/>}
        <Tile title={title} icon={Icon} color={tone.ink} tint={tone.pale} detail={kind === 'link' ? undefined : '\u200e' + recipient +
          (id==='general'?'\n'+p.t('للحلقات الأونلاين وكرة القدم والاستفسارات العامة','Online lessons, football and general enquiries'):'')}
          onPress={() => p.go('contact', {sub: id})}/>
      </React.Fragment>
    })}
  </Stack>
}

export function Policies({p}: {p: Page}) {
  const {route, t, go} = p
  return <Row wrap gap={6} style={{justifyContent:'center'}}>
    {route.name !== 'privacy' && <Button compact variant="text" label={t('الخصوصية', 'Privacy')} onPress={() => go('privacy')}/>}
    {route.name !== 'refund' && <Button compact variant="text" label={t('الاسترداد', 'Refunds')} onPress={() => go('refund')}/>}
    {route.name !== 'contact' && <Button compact variant="text" label={t('تواصل معنا', 'Contact us')} onPress={() => go('contact')}/>}
    {route.name !== 'about' && <Button compact variant="text" label={t('عن أوتاد', 'About Awtad')} onPress={() => go('about')}/>}
  </Row>
}

export function KeyValues({rows}: {rows: Fact[]}) {
  const {compact, dir, width, fontScale} = useLayout()
  return <Stack gap={compact ? 7 : 9}>
    {rows.map(([label, value], index) => {
      const latin = /^\+?\d+$/.test(value) || /^\S+@\S+$/.test(value) || /^\d{2}:\d{2}$|^\d{4}-\d\d-\d\d$/.test(value)
      const stacked = compact && (fontScale > 1.2 || label.length > 13 || value.includes('\n') || value.length > (width < 360 ? 16 : 21))
      return <React.Fragment key={index}>
        {index > 0 && <Line/>}
        <Stack style={{flexDirection: stacked ? 'column' : dir}} gap={stacked ? 2 : 12}>
          <Txt size={14} color={c.muted} style={!stacked && {width: '34%'}}>{label}</Txt>
          <Txt natural weight="medium" selectable style={[!stacked && {flex: 1}, latin && {writingDirection: 'ltr'}]}>{value}</Txt>
        </Stack>
      </React.Fragment>
    })}
  </Stack>
}
