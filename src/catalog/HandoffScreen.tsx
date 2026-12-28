import React, { useRef, useState } from 'react'
import { Linking, Platform } from 'react-native'
import { ArrowLeft, ArrowRight, ExternalLink, MessageCircle } from 'lucide-react-native'
import type { Registration } from '../core/types'
import { Button, Card, Line, NoticeBox, Row, Stack, Txt, c, useLayout } from '../ui'
import { receivedRequest } from './drafts'
import { requestLink, requestPreview } from './handoff'
import { accents } from './palette'
import { SymbolBox, type CatalogProps } from './shared'

export function HandoffScreen({p, request}: {p: CatalogProps; request?: Registration}) {
  const {t, demo, back} = p
  const {ar} = useLayout()
  const [status, setStatus] = useState<'opening' | 'opened' | 'error'>()
  const opening = useRef(false)
  const returnButton = <Button label={t('الرجوع إلى الطلب', 'Back to application')} variant="outline"
    onPress={back} icon={ar ? ArrowRight : ArrowLeft}/>
  if (!request) return <Card>
    <NoticeBox text={t('انتهت المعاينة. إذا كان لديك مرجع الطلب، استخدمه للمتابعة مع الإدارة دون إعادة التسجيل.',
      'The preview has expired. If you have your reference, follow up with the office without reapplying.')}/>
    {returnButton}
  </Card>
  const {recipient, text} = requestPreview(request, t)
  async function open() {
    if (opening.current || demo || !request) return
    // A pending navigation or account switch may have cleared this preview.
    if (receivedRequest(p.actor, demo, request.activity, p.route.id) !== request) return
    const url = requestLink(request, t, demo)
    if (!url) { setStatus('error'); return }
    opening.current = true
    setStatus('opening')
    try {
      if (Platform.OS === 'web') window.open(url, '_blank', 'noopener,noreferrer')
      else await Linking.openURL(url)
      setStatus('opened')
    } catch {
      opening.current = false
      setStatus('error')
    }
  }
  return <Card style={{maxWidth:690, width:'100%', alignSelf:'center'}}>
    <Row>
      <SymbolBox icon={MessageCircle} tone={accents.message}/>
      <Txt heading size={21} weight="bold">{t('معاينة طلبك على واتساب', 'Preview your WhatsApp draft')}</Txt>
    </Row>
    <Txt color={c.muted}>{demo
      ? t('معاينة تجريبية فقط. لا يمكن فتح واتساب ببيانات التجربة.', 'Demo preview only. This draft cannot open in WhatsApp.')
      : t('الطلب مسجّل بالفعل. المتابعة عبر واتساب اختيارية. عند فتح المسودة تصل بيانات الطالب أدناه إلى واتساب وقد يحفظ المتصفح الرابط. أنت من يختار الإرسال هناك.',
        'Your application is on file. Follow-up is optional. Opening the draft shares the student details below with WhatsApp and your browser may save the link. You decide whether to send it there.')}</Txt>
    <Stack gap={8} style={{backgroundColor:accents.message.pale, padding:16, borderRadius:16}}>
      <Txt color={accents.message.ink} size={14} weight="medium">{t('إلى أكاديمية أوتاد', 'To Awtad Academy')}</Txt>
      <Txt selectable weight="bold" align="left" style={{writingDirection:'ltr'}}>{recipient}</Txt>
      <Line/>
      <Txt color={accents.message.ink} size={14} weight="medium">{t('نص الرسالة كاملًا', 'Full message')}</Txt>
      <Txt selectable testID="catalog-whatsapp-text">{text}</Txt>
    </Stack>
    {status === 'error' && <NoticeBox tone="error" text={t('تعذّر فتح الرسالة كاملة. حدّد النص وانسخه يدويًا إلى الرقم الظاهر. لم تُرسل الرسالة.',
      'Could not open the complete draft. Select the text and copy it manually to the number shown. No message was sent.')}/>}
    {status === 'opened' && <Txt accessibilityLiveRegion="polite" weight="medium">{t('طلبنا فتح المسودة فقط. إن لم تظهر، انسخ النص إلى الرقم أعلاه. لم نرسل رسالة أو طلبًا آخر.',
      'If the draft did not open, copy the text to the number above. We have not sent a message or another application.')}</Txt>}
    {!demo && <Button testID="catalog-whatsapp-open" icon={ExternalLink} disabled={status === 'opening' || status === 'opened'}
      label={t('فتح المسودة في واتساب', 'Open in WhatsApp')} onPress={open}/>}
    {returnButton}
  </Card>
}
