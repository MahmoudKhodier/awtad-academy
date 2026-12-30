import React, {useState} from 'react'
import {Linking, Platform} from 'react-native'
import {Copy, Download, MessageCircle} from 'lucide-react-native'
import type {ScreenProps} from '../core/types'
import {Button, Card, NoticeBox, Row, Section, Stack, Tag, Txt, c} from '../ui'
import type {Invite} from './client'
import {groupCode} from './activation'
import {whatsappNumber} from './columns'
import {inviteLink, inviteMessage, roleTitle} from './text'
import {writeWorkbook} from './xlsx'

/** Use the address the manager is on, unless the server gives the public one. */
export const appAddress = (known?:string) => known ??
  (Platform.OS==='web' && typeof window!=='undefined' && window.location?.origin ? window.location.origin+window.location.pathname : undefined)

export function Invites({p,invites,base,close}:{p:ScreenProps;invites:Invite[];base?:string;close:()=>void}) {
  const {t} = p
  const [sent,setSent] = useState<ReadonlySet<string>>(new Set())
  const [limit,setLimit] = useState(12)
  const [status,setStatus] = useState<{id:string;text:string;failed?:boolean}>()
  const mark = (id:string) => setSent(old => new Set(old).add(id))
  const say = (id:string,text:string,failed=false) => setStatus({id,text,failed})
  async function whatsapp(invite:Invite,phone:string) {
    try {
      await Linking.openURL('https://wa.me/'+phone+'?text='+encodeURIComponent(inviteMessage(invite,base)))
      mark(invite.accountId)
      say(invite.accountId,t('فتحنا واتساب بالرسالة. راجع الاسم ثم اضغط إرسال.','WhatsApp is open with the message. Check the name, then send.'))
    } catch {say(invite.accountId,t('تعذّر فتح واتساب. انسخ الرسالة.','Couldn’t open WhatsApp. Copy the message.'),true)}
  }
  async function copy(invite:Invite) {
    try {
      const clipboard = require('expo-clipboard') as typeof import('expo-clipboard')
      if (!await clipboard.setStringAsync(inviteMessage(invite,base))) throw new Error('clipboard')
      mark(invite.accountId)
      say(invite.accountId,t('نُسخت الرسالة. الصقها لصاحب الحساب فقط.','Message copied. Paste it to the account owner only.'))
    } catch {say(invite.accountId,t('تعذّر النسخ. استخدم الكود الظاهر.','Couldn’t copy. Use the code shown.'),true)}
  }
  async function download() {
    try {
      const {saveWorkbook} = require('./files') as typeof import('./files')
      await saveWorkbook(writeWorkbook([{name:'الدعوات',header:['الاسم','النوع','الطلاب','الموبايل','اسم الدخول','كود التفعيل','الرابط','صالح حتى','الرسالة'],
        widths:[28,14,34,20,20,22,46,16,60],rows:invites.map(i => [i.name,roleTitle(a => a,i.role),i.students.join('، '),i.phone ?? '',i.login,
          groupCode(i.secret),inviteLink(i,base) ?? '',i.expires.slice(0,10),inviteMessage(i,base)])}]),'awtad-invitations.xlsx',t('دعوات الحسابات','Account invitations'))
      say('all',t('الملف فيه أكواد دخول. احفظه في مكان خاص واحذفه بعد الإرسال.','This file has sign-in codes. Keep it private and delete it after sending.'))
    } catch {say('all',t('تعذّر حفظ الملف على هذا الجهاز.','Couldn’t save the file on this device.'),true)}
  }
  const order = [...invites].sort((a,b) => Number(sent.has(a.accountId))-Number(sent.has(b.accountId)))
  const feedback = (id:string) => status?.id===id && <Txt size={14} color={status.failed ? c.danger : c.success} accessibilityLiveRegion="polite">{status.text}</Txt>
  return <Card testID="invites">
    <Section title={t('الدعوات الجاهزة','Invitations ready')+' · '+invites.length}
      subtitle={t('كل شخص يفتح رابطه ويختار كلمة المرور بنفسه.','Each person opens their link and chooses a password.')}/>
    <NoticeBox text={t('الأكواد تظهر الآن فقط. لو خرجت من الصفحة، جهّز دعوات جديدة من «الحسابات والدعوات» في أي وقت.',
      'Codes are only shown now. If you leave, you can prepare new invitations in Accounts at any time.')}/>
    {invites.length>1 && <Stack gap={6}>
      <Row wrap><Button variant="outline" icon={Download} label={t('تنزيل كل الدعوات Excel','Download all as Excel')} onPress={download}/></Row>
      {feedback('all')}
    </Stack>}
    <Stack gap={0}>{order.slice(0,limit).map(invite => {
      const phone = whatsappNumber(invite.phone)
      return <Stack key={invite.accountId} gap={8} style={{borderTopWidth:1,borderTopColor:c.line,paddingVertical:12}}>
        <Row wrap style={{justifyContent:'space-between'}}>
          <Stack gap={2} style={{flexGrow:1,flexShrink:1,flexBasis:200}}>
            <Txt weight="bold">{invite.name}</Txt>
            <Txt size={14} color={c.muted}>{[roleTitle(t,invite.role),invite.students.join(t('، ',', ')),invite.phone ?? invite.login].filter(Boolean).join(' · ')}</Txt>
          </Stack>
          {sent.has(invite.accountId) && <Tag label={t('فُتحت الرسالة','Message opened')}/>}
        </Row>
        <Row wrap gap={8}>
          {phone && <Button compact icon={MessageCircle} variant={sent.has(invite.accountId)?'outline':'primary'} label={t('إرسال واتساب','Send on WhatsApp')}
            accessibilityLabel={t('إرسال واتساب','Send on WhatsApp')+' · '+invite.name} onPress={() => void whatsapp(invite,phone)}/>}
          <Button compact icon={Copy} variant="outline" label={t('نسخ الرسالة','Copy message')}
            accessibilityLabel={t('نسخ الرسالة','Copy message')+' · '+invite.name} onPress={() => void copy(invite)}/>
          <Txt selectable size={14} weight="medium" style={{writingDirection:'ltr'}}>{groupCode(invite.secret)}</Txt>
        </Row>
        {feedback(invite.accountId)}
      </Stack>
    })}</Stack>
    {invites.length>limit && <Button variant="outline" label={t('عرض المزيد','Show more')+' ('+(invites.length-limit)+')'} onPress={() => setLimit(limit+30)}/>}
    <Row><Button variant="text" label={t('إغلاق الدعوات','Close invitations')} onPress={close}/></Row>
  </Card>
}
