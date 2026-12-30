import React,{useEffect,useState} from 'react'
import {AppState,View,Platform} from 'react-native'
import {ArrowLeft,ArrowRight,BookOpen,Building2,CalendarCheck,ChevronLeft,ChevronRight,GraduationCap,KeyRound,LogIn,MessagesSquare,ShieldCheck,UserRoundPlus,UsersRound} from 'lucide-react-native'
import {Card,Choice,Button,Empty,Field,Line,NoticeBox,Row,Section,Split,Stack,Tag,Tile,Touch,Txt,c,useLayout} from '../ui'
import {LessonArt} from '../ui/Art'
import {roleLabels,rootFor} from '../core/navigation'
import {digits} from '../core/time'
import type {Session} from '../core/session'
import type {Role,Activity,ScreenProps} from '../core/types'
import {comparison,intentName,programName} from '../catalog/content'
import {useApplicationProgress} from '../catalog/useApplicationProgress'
import {Illustration} from '../catalog/Illustration'
import {activityColors} from '../catalog/palette'
import {GoogleGuardianLogin} from '../google'
import type {Accent} from '../ui/palette'

type Auth=ScreenProps&{session:Session;reset:(route:ScreenProps['route'])=>void}
type LoginMethod='password'|'email'|'google'
const roles=['parent','teacher','coordinator','manager'] as const
const details={
 parent:['المصحف والخطة والحلقات وتقارير الأبناء','Quran, study plan, lessons and reports'],
 teacher:['طلابي والحضور وتقييم الحلقات','Students, attendance and assessments'],
 coordinator:['طلبات الأسر والتسجيل والجدول','Family requests, applications and schedule'],
 manager:['متابعة الفريق والجودة والحسابات','Staff, quality and finance']
} as const
const roleAccents={parent:'quran',teacher:'lessons',coordinator:'people',manager:'reports'} as const satisfies Record<typeof roles[number], Accent>
const roleIcons={parent:UsersRound,teacher:GraduationCap,coordinator:CalendarCheck,manager:Building2}

export function Login(p:Auth){
 const {t,lang,actor,go,session:s,reset,demo,busy}=p
 const [role,setRole]=useState<Exclude<Role,'visitor'>>(p.route.role&&p.route.role!=='visitor'?p.route.role:'parent')
 const [accountCode,setAccountCode]=useState(''),[studentCode,setStudentCode]=useState('')
 const [password,setPassword]=useState(''),[email,setEmail]=useState(''),[otp,setOTP]=useState('')
 const [choice,setChoice]=useState<LoginMethod>('password')
 const [requested,setSent]=useState(false),[error,setError]=useState('')
 const primary=role==='parent'
 const googleWeb=primary&&s.googleLogin&&Platform.OS==='web'
 const emailEnabled=primary&&s.emailLogin
 const method=(choice==='google'&&!googleWeb||choice==='email'&&!emailEnabled)?'password':choice
 const optionalPaused=busy||s.loginStatus!=='ready'
 const signInDisabled=method==='password'?busy:optionalPaused
 const code=method==='password'?accountCode:studentCode
 const sent=method==='email'&&requested
 const {wide}=useLayout()
 useEffect(()=>{
   if(demo||actor.role!=='visitor')return
   // Connection events can recheck the public options only. Sending a code
   // and submitting credentials always require a separate user action.
   const check=()=>{void s.checkLoginOptions()}
   if(Platform.OS==='web'){
     if(typeof window==='undefined')return
     window.addEventListener('online',check)
     window.addEventListener('offline',s.loginDisconnected)
     if(window.navigator?.onLine===false)s.loginDisconnected()
     else if(s.loginStatus==='unavailable')check()
     return ()=>{
       window.removeEventListener('online',check)
       window.removeEventListener('offline',s.loginDisconnected)
     }
   }
   if(s.loginStatus==='unavailable')check()
   const sub=AppState.addEventListener('change',state=>{if(state==='active')check()})
   return ()=>sub.remove()
 },[demo,actor.role])
 useEffect(()=>{
   if(choice===method)return
   setChoice(method);setOTP('');setSent(false)
   setError(t('لم تعد هذه الطريقة متاحة. استخدم رمز الحساب وكلمة المرور.','This method is no longer available. Use your account code and password.'))
 },[choice,method])
 const choose=(next:LoginMethod)=>{
   if(busy||next===method)return
   setPassword('');setOTP('');setSent(false);setChoice(next);s.clear();setError('')
 }
 const switchTo=(r:typeof role)=>{
   if(r===role)return
   setAccountCode('');setStudentCode('');setPassword('');setEmail('');setOTP('');setSent(false);setChoice('password');setRole(r);s.clear();setError('')
 }
 const start=async(r:typeof role)=>{
   const ok=await s.signIn({role:r,code:'',password:''})
   if(ok)reset(rootFor(r))
 }
 const signIn=async()=>{
   if(signInDisabled)return
   setError('')
   const user=digits(code.trim())
   if(!user)return setError(t('اكتب الرمز أولًا.','Enter your code first.'))
   if(method==='email'){
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))return setError(t('راجع عنوان البريد الإلكتروني.','Check your email address.'))
    if(!sent){
     if(await s.requestEmail(email.trim(),user))setSent(true)
     return
    }
    if(!/^\d{6}$/.test(digits(otp.trim())))return setError(t('اكتب رمز التحقق المكوّن من 6 أرقام.','Enter the six-digit code.'))
   }else if(!password)return setError(t('اكتب كلمة المرور.','Enter your password.'))
   if(await s.signIn({role,code:user,password:method==='password'?password:'',...(method==='email'?{email:email.trim(),otp:digits(otp.trim())}:{})}))reset(rootFor(role))
 }
 if(!demo&&actor.role!=='visitor')return <Card>
  <Section title={t('أنت مسجل الدخول','You’re signed in')} subtitle={t(...roleLabels[actor.role])}/>
  <Button label={t('العودة لحسابي','Return to my account')} onPress={()=>go('today')}/>
  <Button variant="outline" label={t('إعدادات الحساب','Account settings')} onPress={()=>go('settings')}/>
 </Card>
 return <Stack style={{maxWidth:900,width:'100%',alignSelf:'center'}}>
  {demo&&<Card gap={3} style={{paddingVertical:8}}>
   <Tile icon={LogIn} accent="quran" title={t('دخول الأسرة بحساب الأكاديمية','Sign in with a family account')}
    detail={t('راجع رابط الموقع الرسمي، ثم اختر «متابعة الطالب» وادخل بحساب جوجل المسجّل.','Review the official site link. Choose Student follow-up and sign in with your registered Google account.')}
    onPress={()=>go('contact',{sub:'familySignIn'})}/>
   <Line/>
   <Tile icon={UserRoundPlus} accent="lessons" title={t('تسجيل طالب جديد','New student')} detail={t('قارن الأنشطة وجرّب طلب الالتحاق','Compare programs and try an application')} onPress={()=>go('programs')}/>
  </Card>}
  <Split at={770} ratio={demo?1.35:1}>
   <Card gap={demo?3:7} style={demo?{overflow:'hidden',padding:0,paddingBottom:5}:undefined}>
    {demo?<Stack gap={4} style={{backgroundColor:c.forest,paddingHorizontal:wide?22:16,paddingVertical:13}}>
     <Row gap={9}>
      <ShieldCheck size={22} color="#FFDA93"/>
      <Txt heading size={20} weight="bold" color={c.white}>{t('جرّب أوتاد بدون كلمة مرور','Try Awtad without a password')}</Txt>
     </Row>
     <Txt color="#D7ECE4" size={14}>{t('بيانات تجريبية. تغييراتك على جهازك فقط.','Fictional data. Changes stay on this device.')}</Txt>
    </Stack>:<Section title={t('نوع الحساب','Account type')}/>}
    {roles.map((r,i)=><React.Fragment key={r}>
     {i>0&&<Line/>}
     <Tile testID={'login-role-'+r} icon={roleIcons[r]} accent={roleAccents[r]} title={t(...roleLabels[r])} detail={t(details[r][0],details[r][1])}
      badge={demo&&actor.role===r?t('حسابك','Current'):!demo&&role===r?t('محدد','Selected'):undefined}
      style={{backgroundColor:(!demo&&role===r||demo&&actor.role===r)?c.pale:c.white,paddingHorizontal:demo?16:9}} onPress={()=>{if(!busy){if(demo)void start(r);else switchTo(r)}}}/>
    </React.Fragment>)}
   </Card>
   <Stack>
    {!demo&&<Card>
     <Section title={t('دخول ','Sign in · ')+t(...roleLabels[role])}/>
     {primary&&s.loginStatus==='checking'&&<Txt size={14} color={c.muted} accessibilityLiveRegion="polite">{t('نتحقق من طرق الدخول المتاحة…','Checking sign-in options…')}</Txt>}
     {primary&&s.loginStatus==='unavailable'&&<Stack gap={6}>
       <NoticeBox tone="error" text={t('تعذّر التحقق من طرق الدخول. تأكد من اتصالك بالإنترنت ثم حاول مجددًا.','We couldn’t check sign-in options. Check your connection and try again.')}/>
       <Button compact variant="outline" disabled={busy} label={t('إعادة التحقق من طرق الدخول','Check sign-in options again')} onPress={s.checkLoginOptions}/>
     </Stack>}
     {(googleWeb||emailEnabled)&&<Row wrap gap={6}>
       <Choice disabled={busy} selected={method==='password'} label={t('كلمة المرور','Password')} onPress={()=>choose('password')}/>
       {emailEnabled&&<Choice disabled={optionalPaused} selected={method==='email'} label={t('رمز بالبريد','Email code')} onPress={()=>choose('email')}/>}
       {googleWeb&&<Choice disabled={optionalPaused} selected={method==='google'} label="Google" onPress={()=>choose('google')}/>}
     </Row>}
     {primary&&s.googleLogin&&!googleWeb&&<Txt size={14} color={c.muted}>{t('للدخول بحساب Google، افتح موقع الأكاديمية في المتصفح.','For Google sign-in, open the academy website in your browser.')}</Txt>}
     {primary&&method==='password'&&<Txt size={14} color={c.muted}>{t('اكتب رقم الموبايل المسجّل في الأكاديمية أو رمز الحساب. إذا كنت طالبًا، اطلب المساعدة من وليّ أمرك.','Use the mobile number registered with the academy, or your account code. Students can ask a parent for help.')}</Txt>}
     <Field label={method==='password'?t('رقم الموبايل أو رمز الحساب','Mobile or account code'):t('رمز الطالب','Student code')} value={code} onChangeText={method==='password'?setAccountCode:setStudentCode} autoCapitalize="none" autoCorrect={false} maxLength={96} editable={!busy&&!sent}/>
     {method==='password'&&<Field label={t('كلمة المرور','Password')} value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} secureTextEntry editable={!busy} onSubmitEditing={signIn} enterKeyHint="done"/>}
     {method==='email'&&<>
      <Field label={t('بريد وليّ الأمر المعتمد','Verified guardian email')} value={email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onChangeText={setEmail} editable={!busy&&!sent}/>
      {sent&&<>
       <NoticeBox text={t('إذا كان البريد مرتبطًا بالطالب، سيصل رمز من ٦ أرقام إلى وليّ الأمر. الرمز صالح لخمس دقائق.','If this email is linked to the student, a parent will receive a six-digit code. It expires in five minutes.')}/>
       <Field label={t('رمز التحقق','Verification code')} keyboardType="numeric" value={otp} onChangeText={setOTP} maxLength={6} editable={!busy} onSubmitEditing={signIn} enterKeyHint="done"/>
       <Button variant="text" compact disabled={busy} label={t('تغيير البريد أو طلب رمز جديد','Change email or request a new code')} onPress={()=>{setOTP('');setSent(false);setError('');s.clear()}}/>
      </>}
     </>}
     {!!error&&<NoticeBox text={error} tone="error"/>}
     {method==='google'?<GoogleGuardianLogin lang={lang} demo={demo} enabled={googleWeb} busy={signInDisabled} code={digits(code)} begin={s.beginGoogle} verify={s.signInGoogle}/>:
      <Button icon={LogIn} label={method==='email'&&!sent?t('إرسال رمز لهذا البريد','Send code to this email'):t('تسجيل الدخول','Sign in')} onPress={signIn} disabled={signInDisabled}/>}
     <Button variant="text" disabled={busy} icon={KeyRound} label={t('أول مرة أو نسيت كلمة المرور؟ تفعيل حساب','First time or forgot your password? Activate account')} onPress={()=>go('activate')}/>
    </Card>}
    <Card gap={5}>
     {!demo&&<><Tile icon={UserRoundPlus} accent="lessons" title={t('تسجيل طالب جديد','New student')} detail={t('اختيار نشاط وطلب الالتحاق','Browse programs and apply')} onPress={()=>go('programs')}/><Line/></>}
     <Tile icon={MessagesSquare} accent="messages" title={t('مساعدة في الدخول','Sign-in help')} detail={t('للمعلّم والإداري والمدير، اطلب بيانات دخولك من مسؤول الأكاديمية.','Teachers and staff, ask the academy administrator for your sign-in details.')} onPress={()=>go('help',{sub:'staffAccess'})}/>
     {demo&&<><Line/><Tile icon={Building2} title={t('التصفّح كزائر','Browse as a visitor')} onPress={async()=>{if(await s.logout())reset({name:'home'})}}/></>}
    </Card>
   </Stack>
  </Split>
 </Stack>
}

const programs:Activity[]=['online','onsite','football','camp','nursery','course']
const introductions:Record<Activity,[string,string]>={
 online:['حلقات فردية على زووم','One-to-one lessons on Zoom'],onsite:['التجمع الأول والخامس','First and Fifth Settlements'],
 football:['اطلب تمرينة تجريبية مجانية','Request a free trial session'],camp:['مغامرات الشتاء والصحبة','Winter activities and friendships'],
 nursery:['للأطفال من سنتين إلى 5 سنوات','For children aged 2 to 5'],course:['تعرّف على الدورات المتاحة','Explore available courses']
}
export function Welcome(p:Auth){
 const {t,go,route,demo,actor}=p
 const {wide,dir,ar,width,fontScale}=useLayout()
 const narrow=width<360
 const compare=route.name==='programs'
 const headingSize=wide?38:width>=500?30:ar?(narrow?22:26):(narrow?18:22)
 const Arrow=ar?ChevronLeft:ChevronRight
 const guest=actor.role==='visitor'
 const {open,last}=useApplicationProgress(actor,demo)
 const showCompare=!compare&&(!guest||!demo)
 const track=(guest||last)&&<Button testID="catalog-track" compact variant={last?'soft':'text'} icon={CalendarCheck}
   label={last?t('متابعة طلب · عرض المرجع','Track a request · View reference'):t('متابعة طلب','Track a request')}
   onPress={()=>go('registered',last)}/>
 const start=()=>!guest?go('today'):demo?go('programs'):go('login',{role:'parent'})
 return <Stack gap={wide?24:16}>
  {route.name==='home'&&<View style={{borderRadius:wide?28:22,overflow:'hidden',backgroundColor:c.nav,minHeight:wide?300:narrow?185:208,justifyContent:'center'}}>
   <LessonArt welcome/>
   <Stack gap={wide?14:8} style={{paddingVertical:wide?32:17,[ar?'paddingRight':'paddingLeft']:wide?40:narrow?13:18,
     width:wide?'51%':fontScale>1.12?'61%':ar?'53%':'58%',alignSelf:ar?'flex-end':'flex-start'}}>
    <Txt color="#F7D089" size={wide?17:15} weight="medium">{t('أكاديمية أوتاد','Awtad Academy')}</Txt>
    <Txt heading color={c.white} weight="bold" size={headingSize} style={{lineHeight:Math.ceil(headingSize*1.46)}}>{t('نحفظ القرآن،\nونعيش معانيه.','Learn the Quran.\nLive its lessons.')}</Txt>
    <Row><Touch onPress={start} accessibilityLabel={guest&&demo?t('مقارنة الأنشطة','Compare programs'):undefined} style={{flexDirection:dir,alignItems:'center',gap:narrow?5:9,paddingHorizontal:narrow?10:16,paddingVertical:11,backgroundColor:'#FFE2A6',borderRadius:14,minHeight:49,flexShrink:1}} hoverStyle={{backgroundColor:'#FFD18A'}}>
     <Txt color={c.forest} weight="bold" size={narrow?15:!ar&&!wide?14:16}>{guest?demo?t('مقارنة الأنشطة',narrow?'Compare':'Compare programs'):t('دخول الطالب','Student sign-in'):t('العودة لحسابي','My account')}</Txt>
     <Arrow size={narrow?17:20} color={c.forest}/></Touch></Row>
   </Stack>
  </View>}
  {open.length>0&&<Card gap={10}>
   {open.map(({activity,intent,sub,pending})=><Button key={activity+intent} testID={'catalog-resume-'+activity+'-'+intent}
    label={(pending?t('جارٍ الحفظ','Saving'):t('أكمل المسودة','Resume draft'))+' · '+programName(t,activity)+' · '+intentName(t,intent,activity)}
    icon={BookOpen} variant="soft" disabled={pending} onPress={()=>go('register',{activity,sub})}/>)}
   <Txt size={14} color={c.muted}>{t('المسودات ومرجع آخر طلب متاحون هنا حتى إغلاق التطبيق أو إعادة تحميله أو تغيير الحساب.',
    'Drafts and the latest reference are available here until you close, reload or switch accounts.')}</Txt>
  </Card>}
  <Stack gap={2}>
   <Section title={compare?t('قارن بين الأنشطة','Compare programs'):t('اختر نشاطًا','Explore our programs')}
     action={showCompare?<Button compact variant="text" label={t('مقارنة الأنشطة','Compare')} onPress={()=>go('programs')}/>:track}/>
   {showCompare&&track}
   {last&&!open.length&&<Txt size={14} color={c.muted}>{t('انسخ المرجع قبل إغلاق التطبيق أو إعادة تحميله أو تغيير الحساب.',
     'Copy the reference before closing, reloading or switching accounts.')}</Txt>}
   {compare&&<Txt size={14} color={c.muted}>{t('المواعيد والرسوم المعلنة. اختر نشاطًا للتفاصيل والتسجيل.','Published times and fees. Choose a program for details and enrolment.')}</Txt>}
  </Stack>
  <Row wrap gap={wide?14:10} style={{alignItems:'stretch'}}>
   {/* Let the card announce its visible title and details together. A
       title-only label would hide the fees and dates from screen readers. */}
   {programs.map(activity=><Touch key={activity} testID={'program-card-'+activity} onPress={()=>go('program',{activity})}
    style={{flexDirection:dir,alignItems:'center',minHeight:wide?110:narrow?82:90,flexBasis:width>=1250?'31%':wide?'46%':'100%',flexGrow:1,padding:narrow?10:12,gap:narrow?8:12,borderWidth:1,borderColor:c.line,borderRadius:20,backgroundColor:c.white}} hoverStyle={{backgroundColor:activityColors[activity].tint,borderColor:activityColors[activity].hero}}>
    <View style={{backgroundColor:activityColors[activity].hero,borderRadius:15,overflow:'hidden',paddingVertical:4}}><Illustration activity={activity} small width={narrow?58:wide?82:compare?62:71}/></View>
    <Stack gap={4} style={{flex:1}}>
     <Txt weight="bold" color={activityColors[activity].hero} size={narrow&&!compare?16:17}>{programName(t,activity)}</Txt>
     {compare?<>
       {comparison(t,activity).map((line,i)=><Txt key={i} size={i?15:14} weight={i?'medium':'regular'} color={i?c.forest:c.muted}>{line}</Txt>)}
       {(activity==='online'||activity==='football')&&<Txt size={14} color={c.muted}>{t('اسأل الإدارة عن السن والوقت','Ask the office about ages and times')}</Txt>}
       {activity==='onsite'&&<Txt size={14} color={c.muted}>{t('المواعيد حسب الفرع','Times vary by branch')}</Txt>}
     </>:
       <Txt size={14} color={c.muted}>{t(...introductions[activity])}</Txt>}
    </Stack>
    <View style={{borderRadius:12,width:24,height:24,alignItems:'center',justifyContent:'center',backgroundColor:activityColors[activity].tint}}>
      <Arrow size={17} color={activityColors[activity].hero}/>
    </View>
   </Touch>)}
  </Row>
  <Row wrap style={{justifyContent:'center'}}>{(['about','contact','help','privacy','refund'] as const).map((n,i)=>
   <Button key={n} compact variant="text" label={[t('عن الأكاديمية','About'),t('تواصل معنا','Contact'),t('المساعدة','Help'),t('الخصوصية','Privacy'),t('الاسترداد','Refunds')][i]} onPress={()=>go(n)}/>)}</Row>
 </Stack>
}
