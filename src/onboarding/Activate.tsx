import React, {useEffect, useRef, useState} from 'react'
import {KeyRound} from 'lucide-react-native'
import {rootFor} from '../core/navigation'
import type {Session} from '../core/session'
import type {Route, ScreenProps} from '../core/types'
import {Button, Card, Field, NoticeBox, Row, Section, Stack, Txt, c} from '../ui'
import {groupCode, minimumPassword, passwordIssue, readCode} from './activation'
import type {Activation} from './client'
import {roleTitle} from './text'

/** Opened from an invitation link or from the sign-in page. */
export function Activate(p:ScreenProps&{session:Session; reset:(route:Route)=>void}) {
  const {t,actor,session:s,demo,busy,go,reset,route} = p
  const given = route.sub && readCode(route.sub)
  const [code,setCode] = useState(given ? groupCode(given) : '')
  const [account,setAccount] = useState<Activation>()
  const [password,setPassword] = useState(''), [again,setAgain] = useState(''), [visible,setVisible] = useState(false)
  const [issue,setIssue] = useState('')
  const started = useRef(false)
  const signedIn = actor.role!=='visitor'
  async function check(value:string) {
    const secret = readCode(value)
    if (!secret) return setIssue(t('الكود ١٢ حرفًا ورقمًا، مثل ABCD-EFGH-JKMN. انسخه من رسالة الأكاديمية.','The code has 12 letters and numbers, like ABCD-EFGH-JKMN. Copy it from the academy’s message.'))
    setIssue('')
    const result = await s.checkActivation(secret)
    if (result) {setAccount(result); setCode(groupCode(secret))}
  }
  useEffect(() => {
    if (started.current || !given || demo || signedIn) return
    started.current = true
    void check(given)
  },[])
  async function submit() {
    if (!account || busy) return
    const problem = passwordIssue(password,account.role,[account.login])
    if (problem==='short') return setIssue(t('استخدم ','Use at least ')+minimumPassword(account.role)+t(' أحرف أو أكثر.',' characters.'))
    if (problem==='personal') return setIssue(t('لا تستخدم رقم موبايلك ككلمة مرور.','Don’t use your mobile number as the password.'))
    if (problem) return setIssue(t('هذه الكلمة سهلة التخمين. جرّب كلمتين أو ثلاثًا مع أرقام.','This is easy to guess. Try two or three words with numbers.'))
    if (password!==again) return setIssue(t('الكلمتان غير متطابقتين.','The two passwords are different.'))
    setIssue('')
    if (await s.activate(readCode(code)!,password)) reset(rootFor(account.role))
  }
  const wrap = (children:React.ReactNode) => <Stack style={{maxWidth:560,width:'100%',alignSelf:'center'}}><Card>{children}</Card></Stack>
  if (demo) return wrap(<>
    <Section title={t('تفعيل الحساب','Activate account')}/>
    <NoticeBox text={t('النسخة التجريبية لا تحتاج حسابًا أو كلمة مرور. اختر الدور وابدأ.','The demo needs no account or password. Choose a role to start.')}/>
    <Row><Button label={t('اختيار الدور','Choose a role')} onPress={() => go('login')}/></Row></>)
  if (signedIn) return wrap(<>
    <Section title={t('أنت مسجّل الدخول بحساب آخر','You are signed in to another account')} subtitle={actor.name}/>
    <Txt>{t('سجّل الخروج أولًا، ثم افتح رابط الدعوة مرة أخرى.','Sign out first, then open the invitation link again.')}</Txt>
    <Row wrap><Button disabled={busy} label={t('تسجيل الخروج','Sign out')} onPress={() => void s.logout()}/>
      <Button variant="outline" label={t('العودة لحسابي','Return to my account')} onPress={() => go('today')}/></Row></>)
  if (!account) return wrap(<>
    <Section title={t('تفعيل الحساب','Activate account')} subtitle={t('أول مرة تدخل، أو نسيت كلمة المرور','First sign-in or forgotten password')}/>
    <Field label={t('كود التفعيل من الأكاديمية','Activation code from the academy')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false}
      maxLength={2000} editable={!busy} placeholder="ABCD-EFGH-JKMN" style={{writingDirection:'ltr'}} onSubmitEditing={() => void check(code)} enterKeyHint="done"/>
    {!!issue && <NoticeBox tone="error" text={issue}/>}
    <Row wrap><Button icon={KeyRound} disabled={busy} label={t('متابعة','Continue')} onPress={() => void check(code)}/>
      <Button variant="text" label={t('عندي كلمة مرور','I have a password')} onPress={() => go('login')}/></Row>
    <Txt size={14} color={c.muted}>{t('ليس معك كود؟ اطلبه من إدارة الأكاديمية على واتساب.','No code? Ask the academy office on WhatsApp.')}</Txt></>)
  return wrap(<>
    <Section title={t('أهلًا، ','Welcome, ')+account.name} subtitle={account.reset ? t('اختر كلمة مرور جديدة','Choose a new password') : t('اختر كلمة مرور لحسابك','Choose a password for your account')}/>
    <Stack gap={2} style={{backgroundColor:c.pale,borderRadius:14,padding:12}}>
      <Txt size={14} color={c.muted}>{roleTitle(t,account.role)+' · '+t('اسم الدخول بعد ذلك','Your sign-in name from now on')}</Txt>
      <Txt weight="bold" selectable style={{writingDirection:'ltr'}}>{account.login}</Txt>
    </Stack>
    <Field label={t('كلمة المرور','Password')} hint={minimumPassword(account.role)+t(' أحرف أو أكثر. الجملة القصيرة أسهل في الحفظ.',' or more characters. A short phrase is easier to remember.')}
      value={password} onChangeText={setPassword} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" editable={!busy} maxLength={256}/>
    <Field label={t('اكتبها مرة أخرى','Enter it again')} value={again} onChangeText={setAgain} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false}
      autoComplete="new-password" editable={!busy} maxLength={256} onSubmitEditing={() => void submit()} enterKeyHint="done"/>
    <Row><Button compact variant="text" label={visible ? t('إخفاء كلمة المرور','Hide password') : t('إظهار كلمة المرور','Show password')} onPress={() => setVisible(!visible)}/></Row>
    {!!issue && <NoticeBox tone="error" text={issue}/>}
    <Row><Button disabled={busy} label={t('تفعيل ودخول','Activate and sign in')} onPress={() => void submit()}/></Row></>)
}
