import React, { useState } from 'react'
import { Linking, Platform } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { ArrowLeft, ArrowRight, BookOpen, Copy, ExternalLink, Mail, MessageCircle, Phone, RotateCcw, ShieldCheck } from 'lucide-react-native'
import { Button, Card, Line, NoticeBox, Row, Section, Split, Stack, Tile, Touch, Txt, useLayout, c } from '../ui'
import type { Destination } from './destinations'
import { destinations, resolveDestination } from './destinations'
import fontLicenses from './fontLicenses.json'
import { policyCopy, policyWarning, type Policy } from './policies'
import { Articles, Links, Policies, SymbolBox, type Page } from './shared'
import { accents, activityColors } from './palette'

function FontLicenses({t}: Pick<Page, 't'>) {
  const [expanded, setExpanded] = useState(false)
  const title = t('تراخيص الخطوط', 'Font licenses')
  const english = Platform.OS === 'web' ? {lang: 'en'} : {accessibilityLanguage: 'en'}
  return <Card gap={12} style={{padding: 6}}>
    <Touch accessibilityLabel={title} aria-expanded={expanded} onPress={() => setExpanded(open => !open)}
      style={{paddingHorizontal: 12, borderRadius: 14}} hoverStyle={{backgroundColor: c.pale}}>
      <Row wrap style={{minHeight: 44, justifyContent: 'space-between'}}>
        <Txt weight="bold" color={c.forest}>{title}</Txt>
        <Txt size={14} weight="medium" color={c.primary}>{expanded ? t('إخفاء', 'Hide') : t('عرض', 'Show')}</Txt>
      </Row>
    </Touch>
    {expanded && <Stack style={{width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: 12}}>
      {Object.entries(fontLicenses).map(([family, notice]) => <Stack key={family} gap={10}>
        <Line/>
        <Txt {...english} natural heading weight="bold" color={c.forest}>{family}</Txt>
        <Txt {...english} natural selectable size={15}>{notice}</Txt>
      </Stack>)}
    </Stack>}
  </Card>
}

export function PolicyScreen({p, policy}: {p: Page; policy: Policy}) {
  const {t, demo, back} = p
  const rules = policy === 'rules'
  const title = {
    rules: t('شروط حلقات الأونلاين', 'Online lesson terms'),
    refund: t('الاسترداد والإلغاء', 'Refunds and cancellations'),
    privacy: t('خصوصية الأسرة والطالب', 'Family and student privacy'),
  }[policy]
  return <Stack>
    <Split at={880} ratio={1.8}>
      <Card>
        <Row><SymbolBox icon={rules ? BookOpen : ShieldCheck} tone={rules
          ? {ink:activityColors.online.hero, pale:activityColors.online.tint}
          : policy === 'refund' ? accents.money : accents.dates}/><Txt heading size={21} weight="bold">{title}</Txt></Row>
        <Txt size={14} color={c.muted}>
          {rules ? t('ملخّص شروط الاشتراك في الحلقات الفردية على زووم.', 'Summary of individual Zoom lesson terms.')
            : policy === 'refund'
            ? t('شروط الأونلاين وسياسة الأنشطة الأخرى. راجع الإدارة لتأكيد المبلغ.', 'Online terms and the policy for other programmes. Confirm the amount with the office.')
            : t('ملخّص سياسة الموقع الرسمي المنشورة بتاريخ 7 أكتوبر 2026. قد تختلف خدمات هذه النسخة.', 'Official website policy published on 7 October 2026. This app’s providers may differ.')}
        </Txt>
        <NoticeBox text={policyWarning(t, policy, demo)}/>
        <Articles rows={policyCopy(t, policy)}/>
        <Button label={t('رجوع', 'Back')} onPress={back}/>
      </Card>
      <Card>
        <Section title={t('راجع المصدر', 'Check the source')}/>
        <Links p={p} ids={rules ? ['home','refund','online'] : policy === 'refund'
          ? ['refund','refundEmail','officeCall'] : ['privacy','privacyEmail','officeCall']}/>
        {!rules && policy === 'refund' && <Button label={t('شروط الأونلاين', 'Online terms')} variant="outline" onPress={() => p.go('rules',{activity:'online'})}/>}
      </Card>
    </Split>
    {policy === 'privacy' && <FontLicenses t={t}/>}
    <Policies p={p}/>
  </Stack>
}

export function About({p}: {p: Page}) {
  const {t, go} = p
  return <Stack>
    <Split at={780} ratio={1.45}>
      <Stack>
        <Card style={{backgroundColor: c.forest, borderColor: c.forest}}>
          <Txt size={25} weight="bold" color={c.white} heading>{t('أكاديمية أوتاد', 'Awtad Academy')}</Txt>
          <Txt color="#E1F5EB">{t('نتعلّم القرآن ونمارس الرياضة ونكتشف مهارات جديدة. يشارك ولي الأمر في متابعة التقدّم من أول يوم.',
            'Learn Quran, play sport and discover new skills. Families can follow each learner’s progress from day one.')}</Txt>
          <Txt size={15} color="#FFDA94">{t('مؤسسة أوتاد الخير · رقم 880', 'Awtad Al Khair Foundation · No. 880')}</Txt>
        </Card>
        <Card>
          <Articles rows={[
            [t('في المقر وعن بُعد', 'At the academy and online'), t('في التجمع الأول والتجمع الخامس بالقاهرة الجديدة وعبر الإنترنت. تشمل الأنشطة القرآن وكرة القدم والحضانة والمعسكرات والكورسات.',
              'Based in First and Fifth Settlement in New Cairo and online. Activities include Quran, football, nursery, camps and courses.')],
            [t('مؤسس الأكاديمية', 'Founder'), t('ياسر ممدوح يقدّم محتوى مبسّطًا عن الدين والحياة، من سلسلة «فيديو الجمعة» إلى كتابيه «من الصفر» و«يوم في حياة النبي».',
              'Yasser Mamdouh shares short reflections on faith and daily life in his Friday videos and books, From Zero and A Day in the Life of the Prophet.')],
          ]}/>
          <Button label={t('استكشف البرامج', 'Explore programmes')} onPress={() => go('programs')}/>
        </Card>
      </Stack>
      <Card>
        <Links p={p} ids={['home','general']}/>
        <Section title={t('تابع ياسر ممدوح', 'Follow Yasser Mamdouh')}/>
        <Links p={p} ids={['facebook','youtube','instagram','tiktok','x']}/>
      </Card>
    </Split>
    <Policies p={p}/>
  </Stack>
}

function Preview({p, item}: {p: Page; item: Destination}) {
  const {t, back} = p
  const {ar} = useLayout()
  const {title, recipient, href, text, kind} = item
  const [status, setStatus] = useState<'opened' | 'copied' | 'error'>()
  const what = {
    link: t('فتح الرابط الخارجي', 'Open external link'),
    phone: t('فتح تطبيق الهاتف', 'Open dialler'),
    mail: t('فتح مسودة البريد', 'Open email draft'),
    whatsapp: t('فتح المسودة في واتساب', 'Open in WhatsApp'),
  }[kind]
  async function launch() {
    try {
      if (Platform.OS === 'web') window.open(href, '_blank', 'noopener,noreferrer')
      else await Linking.openURL(href)
      setStatus('opened')
    } catch { setStatus('error') }
  }
  async function copy() {
    try { setStatus(await Clipboard.setStringAsync(recipient) ? 'copied' : 'error') }
    catch { setStatus('error') }
  }
  const help = text
    ? t('سيفتح التطبيق الخارجي بهذه المسودة فقط. لن ننقل طلبك أو بيانات الطالب. الإرسال من واتساب أو البريد بيدك.',
      'The external app will receive only the draft below. No application or student details are included. You choose whether to send it there.')
    : kind === 'phone'
    ? t('سيفتح تطبيق الهاتف على هذا الرقم.', 'This opens your dialler with this number.')
    : p.route.sub === 'campForm'
    ? t('هذا نموذج حجز حقيقي خارج التطبيق. لا تُنقل بيانات الطلب إليه. لا تُرسل بيانات التجربة.',
      'This is a real booking form outside the app. No application details are transferred. Do not submit demo data.')
    : t('سيُفتح هذا العنوان خارج التطبيق.', 'This address opens outside the app.')
  return <Card style={{maxWidth: 680, alignSelf:'center', width:'100%'}}>
    <Row>
      <SymbolBox icon={{mail: Mail, phone: Phone, whatsapp: MessageCircle, link: ExternalLink}[kind]} tone={kind === 'link' ? accents.dates : accents.message}/>
      <Txt heading size={20} weight="bold">{title}</Txt>
    </Row>
    {p.route.sub === 'familySignIn' && <Stack gap={5}>
      <Txt weight="medium">{t('١. افتح الموقع واختر «متابعة الطالب».','1. Open the website and choose Student follow-up.')}</Txt>
      <Txt>{t('٢. اختر «الدخول بحساب جوجل» بالبريد المسجّل لدى الأكاديمية.','2. Sign in with the Google account registered with the academy.')}</Txt>
    </Stack>}
    <Txt color={c.muted}>{help}</Txt>
    <Stack gap={8} style={{backgroundColor:c.pale, padding:16, borderRadius:14}}>
      <Txt size={14} color={c.muted}>{kind === 'link' ? t('العنوان', 'Address') : t('إلى', 'To')}</Txt>
      <Txt weight="bold" selectable align="left" style={{writingDirection:'ltr'}}>{recipient}</Txt>
      {text && <>
        <Txt size={14} color={c.muted}>{t('نص الرسالة كاملًا', 'Full message')}</Txt>
        <Txt selectable>{text}</Txt>
      </>}
    </Stack>
    {status && <NoticeBox tone={status === 'error' ? 'error' : 'info'} text={
      status === 'error' ? t('تعذّر تنفيذ الإجراء. حدّد العنوان أو الرقم وانسخه يدويًا.', 'Action unavailable. Select the address or number to copy it manually.')
        : status === 'copied' ? t('تم النسخ.', 'Copied.')
        : t('طُلب فتح الوجهة الخارجية. إن لم تفتح، انسخ العنوان أو الرقم. لم يُرسل شيء من هنا.',
          'Opening requested. If it did not open, copy the address or number. Nothing has been sent from here.')}/>}
    <Button label={what} icon={ExternalLink} onPress={launch}/>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Button icon={Copy} variant="outline" label={kind === 'link' ? t('نسخ الرابط', 'Copy link') : kind === 'mail' ? t('نسخ البريد', 'Copy email address') : t('نسخ الرقم', 'Copy number')} onPress={copy}/>
      <Button variant="text" label={t('رجوع', 'Back')} icon={ar ? ArrowRight : ArrowLeft} onPress={back}/>
    </Row>
  </Card>
}

function EmailTopics({p}: {p: Page}) {
  const {t, go} = p
  const directory = destinations(t)
  const topics = [
    ['email', t('استفسار عام', 'General enquiry'), Mail, accents.message],
    ['refundEmail', directory.refundEmail.title, RotateCcw, accents.money],
    ['privacyEmail', directory.privacyEmail.title, ShieldCheck, accents.dates],
  ] as const
  const {title, recipient} = directory.email
  const shared = topics.every(([id]) => directory[id].recipient === recipient)
  return <Stack gap={0}>
    <Stack gap={2} style={{paddingTop: 12, paddingBottom: 4}}>
      <Txt heading size={17} weight="bold">{title}</Txt>
      {shared && <Txt selectable size={14} color={c.muted} style={{writingDirection:'ltr'}}>{recipient}</Txt>}
    </Stack>
    {topics.map(([id, label, icon, tone], index) => <React.Fragment key={id}>
      {index > 0 && <Line/>}
      <Tile title={label} icon={icon} color={tone.ink} tint={tone.pale}
        detail={shared ? undefined : '\u200e' + directory[id].recipient}
        onPress={() => go('contact', {sub: id})}/>
    </React.Fragment>)}
  </Stack>
}

export function Contact({p}: {p: Page}) {
  const {route, t} = p
  const item = resolveDestination(t, route.sub === 'familySignIn' ? 'home' : route.sub)
  if (item) return <Preview p={p} key={route.sub} item={item}/>
  return <Stack>
    <Split>
      <Card>
        <Section title={t('تواصل مع أوتاد', 'Contact Awtad')} subtitle={t('للاشتراكات والمدفوعات والاسترداد', 'Subscriptions, payments and refunds')}/>
        <Stack gap={0}>
          <Links p={p} ids={['general','officeCall']}/>
          <Line/>
          <EmailTopics p={p}/>
        </Stack>
      </Card>
      <Card>
        <Section title={t('المقر والأنشطة', 'Location and programmes')} subtitle={t('التجمع الأول، القاهرة الجديدة', 'First Settlement, New Cairo')}/>
        <Links p={p} ids={['map','onsite','nursery','camp','contact']}/>
      </Card>
    </Split>
    <Policies p={p}/>
  </Stack>
}
