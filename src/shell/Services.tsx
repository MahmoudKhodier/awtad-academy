import React,{useState,useRef} from 'react'
import {Platform,View,TextInput} from 'react-native'
import {
 Gamepad2,Presentation,Link2,ChevronDown,ChevronUp,ChevronLeft,ChevronRight,
 LogIn,LogOut,MessageCircle,RefreshCw,Search,Settings,UsersRound,
} from 'lucide-react-native'
import {useScheme, Button,Card,Choice,Empty,Field,Line,NoticeBox,Row,Section,Split,Stack,Tile,Touch,Txt,c,useLayout} from '../ui'
import {UpdateSettings} from '../updates'
import {PushSettings} from '../push'
import {Illustration} from '../catalog/Illustration'
import {activityActions} from '../catalog/palette'
import {gamesForSearch,implicitHit,programsForSearch,rankedHits,studentsForSearch,type Hit} from './search'
import {useApplicationProgress} from '../catalog/useApplicationProgress'
import {display} from '../family/model'
import {roleLabels,label,canOpen} from '../core/navigation'
import type {Route,RouteName,ScreenProps} from '../core/types'
import {onlineHold} from '../core/attendance'
import {groups as helpGroups,searchTopics,topicsFor,type HelpGroup} from './help'
import {normalize} from '../core/time'
import {icons,directory,pageTitle} from './directory'
import {pick,accents,toneFor} from '../ui/palette'
import type {Session} from '../core/session'

type Page=ScreenProps&{session:Session;signOut:()=>void}
function service(p:ScreenProps,name:RouteName) {
 const office=name==='change'&&(p.actor.role==='coordinator'||p.actor.role==='manager')
 const route:Route=office?{name:'schedule',sub:'open'}:{name}
 if(name==='email'&&p.actor.role==='parent')return {route,title:p.t('تغيير بريد الدخول','Change sign-in email')}
 return {route,title:office?p.t('البحث عن موعد شاغر','Find openings'):label(p.t,name)}
}
const keywords:Partial<Record<RouteName,string>>={
 activate:'تفعيل كود دعوة أول مرة activation invite code',
 login:'دخول حساب سجل جوجل مستخدم استعادة نسيت كلمه المرور google gmail sign in login forgotten password account',
 programs:'تسجيل طالب جديد الالتحاق الأنشطة التقديم حجز تجربة register enrol apply programs activities',
 settings:'تحديث تحديثات لغة الخط الاشعارات تنزيل تحديث تلقائي نسخة update updates version language settings',
 schedule:'حلقة زووم Zoom مواعيد وقت حصة الجدول lesson',
 plan:'ورد حفظ مراجعة الواجب homework reading',
 learning:'القرآن التفسير التلاوة سورة استماع اسمع ترتيل علامة محفوظة علامات مرجعية quran listen tafsir bookmarks',
 email:'الحساب تغيير البريد حساب جيميل جوجل gmail google email',
 link:'أبناء الأسرة اخوات طفل add child sibling',
 payments:'حالة الدفع دفع الاشتراك المصاريف الأقساط ايصالات إيصال سند التحويل receipts proof payment subscription fees',
 quality:'تقرير شهري تقييم المعلم rating feedback monthly',
 request:'تعويض اعتذار تواصل تعديل شكاوى دعم استفسار makeup question support',
 messages:'صوت صورة اسأل المعلم واجب سؤال اشعار رسالة chat audio voice inbox',
 family:'طفل آخر طالب اخوة تغيير تبديل siblings student',
 notices:'تذكير تنبيهات تقويم reminders calendar',
 subscriptions:'تجديد إيقاف انسحاب renew stop',
}
function secondaryServices({actor,t}:ScreenProps):Hit[]{
 const result:Hit[]=[]
 if(actor.role==='teacher')result.push({route:{name:'tools',sub:'zoomReview'},title:t('توضيحات حضور زووم','Zoom attendance questions'),keywords:'زوم حضور متأخر اجتماع غياب zoom attendance clarification'})
 if(actor.role==='manager'||actor.role==='coordinator'){
   result.push({route:{name:'enrollments',sub:'groups'},title:t('الحلقات الجماعية','Group circles'),keywords:'تسجيل مجموعات أرشيف المتقدمين جماعي قراءة group applicants archive'})
   result.push({route:{name:'work',sub:'insights'},title:t('التقارير الدورية','Periodic reports'),keywords:'27 التوقفات الإضافي دقائق إحصائيات minutes usage overtime'})
   result.push({route:{name:'requests',sub:'postponements'},title:t('التأجيلات والتعويض','Postponements & makeups'),keywords:'تأجيل اضطراري emergency'})
 }
 if(actor.role==='manager'){
   result.push({route:{name:'staff',sub:'accounts'},title:t('الحسابات والدعوات','Accounts and invitations'),keywords:'دخول كلمة مرور ولي أمر دعوة واتساب تفعيل كود حساب password invite login whatsapp'})
   result.push({route:{name:'staff',sub:'import'},title:t('إضافة من Excel','Add from Excel'),keywords:'اكسل اكسيل استيراد رفع ملف شيت نقل طلاب أرصدة import spreadsheet upload students'})
   result.push({route:{name:'tools',sub:'connections'},title:t('ربط Zoom وجداول Google','Zoom and Google Sheets'),keywords:'زوم روابط الاجتماع شيت تقارير الحضور meeting links google sheets'})
   result.push({route:{name:'staff',sub:'requirements'},title:t('تحديث بيانات المعلمين','Teacher updates'),keywords:'تاريخ الميلاد المواعيد المتاحة availability birthday'})
 }
 if(canOpen(actor.role,'learning')){
   result.push({route:{name:'learning',sub:'games'},title:t('ألعاب الحفظ','Memory games'),keywords:'العب تمرين تدريب ألعاب العب وتدرب play games practise'})
   result.push({route:{name:'learning',sub:'link'},title:t('ربط الآيات','Link verses'),keywords:'ربط الحفظ link verses'})
   result.push({route:{name:'learning',sub:'board'},title:t('السبورة الذكية','Whiteboard'),keywords:'ارسم سبورة draw board'})
 }
 return result
}
function availableTopics(p:ScreenProps){
 const {actor,student,data,demo}=p
 const held=actor.role==='parent'&&student&&!!onlineHold(data,student.id,actor)
 return topicsFor(actor.role,demo,held,student?.activity==='football').filter(x=>canOpen(actor.role,x.route.name))
}
// The route object exists only for the lifetime of its in-memory history entry.
// No search text or student identifier is written to the URL or device storage.
type FindView={query:string;limit:number;selected?:string}
type HelpView={query:string;group?:HelpGroup;opened?:string}
const findViews=new WeakMap<Route,{owner:string;state:FindView}>()
const helpViews=new WeakMap<Route,{owner:string;state:HelpView}>()
const viewOwner=(p:Page)=>JSON.stringify([p.demo,p.actor.role,p.actor.id,p.student?.id,p.session.viewVersion])
const routeId=(r:Route)=>JSON.stringify([r.name,r.sub,r.id,r.activity,r.game])
const shortcuts:Record<ScreenProps['actor']['role'],string[]>={
 parent:['plan','learning/games','schedule','payments'],
 visitor:['programs','login','registered','contact'],
 teacher:['roster','schedule','reports','learning'],
 manager:['oversight','enrollments','requests','finance'],
 coordinator:['requests','enrollments','schedule/open','roster'],
}
// Include the labels used on the home screen as well as the directory names.
const searchTitles:Partial<Record<RouteName,string[]>>={
 learning:['القرآن','قرآن','Quran','المصحف'],
 schedule:['جدول الحصص'],roster:['ملفات الطلاب','Student records'],
 enrollments:['Registrations'],tools:['الخدمات','Services'],
}
function searchResults(p:ScreenProps,query:string,q:string,students:Hit[],last:ReturnType<typeof useApplicationProgress>['last']){
 const {actor,t,lang}=p
 const all:Hit[]=[]
 const sameReference=last&&normalize(last.id)===q
 const referenceShape=/^(application-[a-z0-9-]+|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(q)
 if(actor.role==='visitor'||last)all.push({
  route:{name:'registered',...(!referenceShape||sameReference?last:undefined)},
  title:last&&(!referenceShape||sameReference)?t('عرض مرجع الطلب','View request reference'):t('متابعة طلب الالتحاق','Track an application'),
  keywords:'متابعة الطلب متابعة طلب التسجيل مرجع الطلب طلب الالتحاق track a request application reference '+(referenceShape?q:''),
 })
 const ids=[...new Set<RouteName>([actor.role==='visitor'?'login':'today',...directory(p).flatMap(a=>a.ids)])]
 if(q&&canOpen(actor.role,'tools'))ids.push('tools')
 const other={...p,t:(arabic:string,en:string)=>lang==='ar'?en:arabic}
 for(const name of ids){
   const hit=service(p,name)
   const titles=[label(a=>a,name),label((_,b)=>b,name),...(searchTitles[name]??[])]
   if(name==='change'||name==='email')titles.push(service(other,name).title)
   if(hit.route.sub==='open')titles.push(pageTitle({...p,route:hit.route}),pageTitle({...other,route:hit.route}))
   all.push({...hit,titles,keywords:[keywords[name]??'',name==='change'?'وقت شاغر موعد متاح openings':''].join(' ')})
 }
 const also=secondaryServices(p)
 const translated=secondaryServices(other)
 all.push(...also.map((hit,i)=>({...hit,titles:[translated[i].title]})),...programsForSearch(t))
 if(q&&canOpen(actor.role,'learning'))all.push(...gamesForSearch(t))
 const quick=q?[]:shortcuts[actor.role].flatMap(key=>all.filter(({route})=>
   (route.sub?route.name+'/'+route.sub:route.name)===key))
 const matches=q?rankedHits(all,query,students):all.filter(x=>!quick.includes(x))
 const topics=q.length>1?searchTopics(availableTopics(p),q):[]
 if(topics.length){
  // Help topics never point to a specific student.
  const known=new Set(matches.filter(x=>x.route.name!=='student').map(x=>routeId(x.route)))
  for(const topic of topics){
   const target=topic.route.name==='learning'&&topic.route.sub==='mushaf'?{name:'learning' as const}:topic.route
   const key=routeId(target)
   if(known.has(key)||target.name==='registered'&&matches.some(x=>x.route.name==='registered')) continue
   known.add(key)
   matches.push({route:target,title:t(...topic.action),description:t(...helpGroups[topic.group])})
  }
 }
 return {quick,matches,automatic:q?implicitHit(matches,query):undefined}
}
function SearchPage(p:Page){
 const {t,actor,go,lang,data,route}=p
 const {ar,wide}=useLayout()
 const owner=viewOwner(p)
 const input=useRef<TextInput>(null)
 const saved=findViews.get(route)
 const initial=saved?.owner===owner?saved.state:undefined
 const [{query,limit,selected},render]=useState<FindView>(()=>initial??{query:'',limit:15})
 function update(state:FindView){
   findViews.set(route,{owner,state})
   render(state)
 }
 const {last}=useApplicationProgress(actor,p.demo)
 const q=normalize(query),searching=!!q
 // Keep the index local to this visit. Actor and data are immutable snapshots.
 const students=React.useMemo(()=>searching?studentsForSearch(actor,data.students,t,data.people):[],
   [searching,actor,data.students,data.people,lang])
 const {quick,matches,automatic}=React.useMemo(()=>searchResults(p,query,q,students,last),
   [query,students,actor,data,p.student,p.demo,lang,last?.activity,last?.id])
 const hits=matches.slice(0,limit)
 const index=selected?hits.findIndex(x=>routeId(x.route)===selected):-1
 const missing=!!selected&&index<0
 // Keep row callbacks stable, but only accept a press from the committed list.
 // A refresh can revoke a profile between touch-down and release.
 const choose=useRef<((hit?:Hit)=>void)|undefined>(undefined)
 React.useLayoutEffect(()=>{
   choose.current=hit=>{
     const target=hit??(selected?hits[index]:automatic)
     if(!target||!hits.includes(target))return
     update({query,limit,selected:routeId(target.route)})
     go(target.route.name,target.route)
   }
   return ()=>{choose.current=undefined}
 })
 const pick=React.useCallback((hit?:Hit)=>choose.current?.(hit),[])
 const reset=()=>{update({query:'',limit:15});input.current?.focus()}
 const restored=useRef(initial?.selected)
 React.useEffect(()=>{
   if(Platform.OS!=='web'||!restored.current)return
   if(index<0){restored.current=undefined;return}
   const frame=requestAnimationFrame(()=>{
     restored.current=undefined
     const item=document.querySelector<HTMLElement>('[data-testid=hit-'+index+']')
     item?.focus({preventScroll:true})
     item?.scrollIntoView({block:'nearest'})
   })
   return ()=>cancelAnimationFrame(frame)
 },[index])
 return <Stack gap={14} style={{width:'100%',maxWidth:840,alignSelf:'center'}}>
  <Card gap={10}>
   <Row style={{alignItems:'flex-end'}} gap={8}>
    <View style={{flex:1}}>
     <Field ref={input} autoFocus={index<0} label={t('ابحث في أوتاد','Search Awtad')} value={query}
      placeholder={actor.role==='visitor'?t('نشاط أو مرجع طلب','Program or reference'):canOpen(actor.role,'roster')?t('اسم طالب أو كود أو خدمة','Student, code or service'):t('مثال، ورد أو ألعاب','Try plan or games')}
      enterKeyHint="done" returnKeyType="search" autoCorrect={false} autoCapitalize="none" maxLength={160}
      onChangeText={text=>update({query:text,limit:15})}
      onSubmitEditing={()=>pick()}
      onKeyPress={e=>{
        const k=e.nativeEvent.key
        if((k!=='ArrowDown'&&k!=='ArrowUp')||!hits.length)return
        e.preventDefault()
        const next=Math.max(0,Math.min(hits.length-1,index+(k==='ArrowDown'?1:-1)))
        if(next===index)return
        update({query,limit,selected:routeId(hits[next].route)})
        if(Platform.OS==='web')document.querySelector('[data-testid=hit-'+next+']')?.scrollIntoView({block:'nearest'})
      }}/>
    </View>
    {!!query&&<Button compact label={t('مسح','Clear')} testID="clear-search" variant="soft" onPress={reset} style={{minHeight:50}}/>}
   </Row>
   {!q&&!!quick.length&&<Stack gap={9}>
    <Txt size={15} weight="medium" color={c.muted}>{t('اختصارات سريعة','Quick links')}</Txt>
    <ServiceGrid items={quick} p={p} quick/>
   </Stack>}
   <Row gap={6} wrap style={{justifyContent:'space-between'}}>
    <Txt accessibilityLiveRegion="polite" color={c.forest} size={16} weight="bold">
      {q?t('نتائج البحث','Results')+' · '+matches.length:t('اختيارات تانية','More destinations')}
    </Txt>
    {wide&&Platform.OS==='web'&&<Txt size={14} color={c.muted}>{t('تنقّل بالأسهم وافتح بـ Enter','Use ↑ ↓ to select and Enter to open')}</Txt>}
   </Row>
   {missing&&<Txt size={14} color={c.muted} accessibilityRole="alert">
    {t('النتيجة اللي اخترتها مش ظاهرة. اختَر نتيجة تانية أو غيّر البحث.','Your selection is no longer shown. Choose another result or change the search.')}
   </Txt>}
   {!!q&&!automatic&&!selected&&matches.length>1&&<Txt size={14} color={c.muted} accessibilityRole="alert">
    {t('فيه أكتر من طالب. راجع الكود واختَر الاسم.','Several students match. Check the code and choose a name.')}
   </Txt>}
   {hits.length?<Stack gap={3}>{hits.map((hit,i)=>
    <SearchResult key={routeId(hit.route)} hit={hit} i={i} active={index===i} ar={ar} pick={pick}/>
   )}</Stack>:<Empty title={t('مفيش نتائج مطابقة','No matching results')} detail={t('جرّب جزءًا من الاسم أو كلمة واحدة بالعربي أو الإنجليزي.','Try part of the name or one word in Arabic or English.')}
        action={<Button variant="outline" label={t('عرض الكل','Show all')} onPress={reset}/>}/>}
   {matches.length>limit&&<Button variant="outline" label={t('نتائج أكثر','More results')+' · '+(matches.length-limit)} onPress={()=>update({query,selected,limit:limit+15})}/>}
  </Card>
 </Stack>
}

const SearchResult=React.memo(function SearchResult({hit,i,active,ar,pick}:{
 hit:Hit;i:number;active:boolean;ar:boolean;pick:(hit:Hit)=>void
}){
 const {route:target,title,description}=hit
 useScheme() // This row is memoized, so follow the colours directly.
 const Mark=serviceIcon(target),Arrow=ar?ChevronLeft:ChevronRight
 const tone=accents[target.activity&&target.name==='program'?activityActions[target.activity]:toneFor(target.name,target.sub)]
 return <Touch testID={'hit-'+i} onPress={()=>pick(hit)}
   accessibilityLabel={[title,description].filter(Boolean).join(' ')} accessibilityState={{selected:active}}
   style={{paddingVertical:7,paddingHorizontal:9,minHeight:54,justifyContent:'center',borderRadius:13,
     borderWidth:1,borderColor:active?tone.solid:'transparent',backgroundColor:active?tone.soft:c.white}} hoverStyle={{backgroundColor:tone.soft}}>
  <Row gap={10}>
   {target.name==='program'&&target.activity?<Illustration small width={43} activity={target.activity}/>:
     <View style={{width:36,height:36,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:active?tone.solid:tone.soft}}>
       <Mark color={active?c.onSolid:tone.solid} size={20}/>
     </View>}
   <Stack gap={0} style={{flex:1}}>
    <Txt size={16} weight="medium" color={tone.ink}>{title}</Txt>
    {!!description&&<Txt size={14} color={c.muted}>{' '+description}</Txt>}
   </Stack>
   <Arrow size={18} color={active?tone.ink:c.muted}/>
  </Row>
 </Touch>
})

function SettingsPage(p:Page){
 const {session:s,t,actor,demo,lang,go,signOut}=p
 const visitor=actor.role==='visitor'
 return <Split at={760}>
   <Stack>
    <Card>
     <Section title={t('الحساب','Account')} subtitle={t(...roleLabels[actor.role])}/>
     {!visitor&&<Txt size={19} weight="bold">{p.student?display(p.student,lang):display(p.data.people.find(x=>x.id===actor.id),lang)}</Txt>}
     {demo&&<NoticeBox text={t('نسخة تجريبية. البيانات على جهازك فقط. استخدم أسماء وملفات تجريبية.','Demo mode. Records stay on this device. Use sample names and files.')}/>}
     {actor.role==='parent'&&<Tile icon={UsersRound} title={t('الطلاب المرتبطون','Linked students')} onPress={()=>go('family')}/>}
     {(demo||visitor)&&<Button icon={LogIn} variant="primary" label={visitor?t('دخول','Sign in'):t('تجربة حساب آخر','Try another role')} onPress={()=>go('login')}/>}
     {!visitor&&<Button icon={LogOut} variant="outline" label={t('تسجيل الخروج','Sign out')} onPress={signOut} disabled={s.busy}/>}
    </Card>
    <Card>
     <Section title={t('لغة العرض','Language')}/>
     <Row wrap>{(['ar','en'] as const).map(k=><Choice key={k} label={k==='ar'?'العربية':'English'} selected={lang===k} onPress={()=>s.language(k)}/>)}</Row>
    </Card>
    <Card>
     <Section title={t('شكل التطبيق','Appearance')}/>
     <Row wrap>{([['light',t('فاتح','Light')],['dark',t('غامق','Dark')],['system',t('مثل الجهاز','Same as device')]] as const).map(([k,name])=>
      <Choice key={k} label={name} selected={s.theme===k} onPress={()=>s.appearance(k)}/>)}</Row>
    </Card>
   </Stack>
   <Stack>
    <PushSettings {...p}/>
    <UpdateSettings demo={demo}/>
    {!visitor&&<Card>
     <Section title={t('بيانات الحساب','Account records')} subtitle={demo?t('تحديث التغييرات المحفوظة على الجهاز','Refresh changes saved on this device'):t('تحميل آخر تغييرات الأكاديمية','Load the latest changes from the academy')}/>
     <Button variant="outline" icon={RefreshCw} label={t('تحديث البيانات','Refresh records')} onPress={s.refresh} disabled={p.busy}/>
     {actor.role==='parent'&&<Tile icon={icons.notices} title={t('الإشعارات والتذكير','Notifications and reminders')} onPress={()=>go('notices')}/>}
    </Card>}
    <Card gap={5}>
     {(['help','about','contact','privacy','refund'] as const).map(id=><Tile key={id} icon={icons[id]} title={label(t,id)} onPress={()=>go(id)}/>)}
    </Card>
   </Stack>
 </Split>
}

function Help(p:Page){
 const {t,actor,go}=p
 const staffAccess=p.route.sub==='staffAccess'
 // Switching demo roles can open this scene with a family or staff session.
 // Always show the public sign-in advice here, without changing that session.
 const topics=staffAccess
  ?topicsFor('visitor',p.demo).sort((a,b)=>Number(b.group==='work')-Number(a.group==='work'))
  :availableTopics(p)
 const owner=viewOwner(p)
 const saved=helpViews.get(p.route)
 const initial=saved?.owner===owner?saved.state:undefined
 const [query,search]=useState(initial?.query??'')
 const [group,select]=useState<HelpGroup|undefined>(initial?.group)
 const [opened,open]=useState<string|undefined>(initial?initial.opened:topics[0]?.key)
 React.useLayoutEffect(()=>{
   helpViews.set(p.route,{owner,state:{query,group,opened}})
 },[p.route,owner,query,group,opened])
 const results=searchTopics(topics,query,group)
 const categories=Array.from(new Set(topics.map(x=>x.group)))
 const reset=()=>{search('');select(undefined);open(topics[0]?.key)}
 const change=(value:string,filter?:HelpGroup)=>{
  search(value);select(filter);open(searchTopics(topics,value,filter)[0]?.key)
 }
 return <Stack gap={16} style={{width:'100%',maxWidth:900,alignSelf:'center'}}>
  <Card gap={12}>
   <Section title={staffAccess?t('مساعدة في الدخول','Sign-in help'):t('الأسئلة الشائعة','Frequently asked questions')} subtitle={staffAccess?undefined:t(...roleLabels[actor.role])}/>
   <Field label={t('ابحث عن سؤالك','Search for a question')} value={query} onChangeText={value=>change(value,group)}
    placeholder={actor.role==='parent'?t('مثال، تغيير موعد أو إيصال','Try reschedule or receipt'):t('اكتب كلمة من سؤالك','Type part of your question')}/>
   {categories.length>1&&<Row wrap gap={6}>
    <Choice selected={!group} label={t('الكل','All')} onPress={()=>change(query)}/>
    {categories.map(key=><Choice key={key} selected={group===key} label={t(...helpGroups[key])}
     onPress={()=>change(query,key)}/>)}
   </Row>}
   {results.map((item,i)=>{
    const expanded=opened===item.key,Arrow=expanded?ChevronUp:ChevronDown
    const question=t(...item.question)
    return <React.Fragment key={item.key}>
     {i>0&&<Line/>}
     <Stack gap={8}>
      <Touch accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded} accessibilityLabel={question}
       style={{minHeight:48,justifyContent:'center',paddingHorizontal:4,borderRadius:10}}
       hoverStyle={{backgroundColor:c.pale}} onPress={()=>open(expanded?undefined:item.key)}>
       <Row gap={12}>
        <Txt size={17} weight="bold" color={expanded?c.primary:c.ink} style={{flex:1}}>{question}</Txt>
        <Arrow size={20} color={expanded?c.primary:c.muted}/>
       </Row>
      </Touch>
      {expanded&&<Stack gap={12} style={{backgroundColor:c.pale,borderRadius:14,padding:14}}>
       <Txt>{t(...item.detail)}</Txt>
       <Row wrap><Button icon={serviceIcon(item.route)} accent={toneFor(item.route.name,item.route.sub)} variant="soft" label={t(...item.action)}
        onPress={()=>go(item.route.name,item.route)}/></Row>
      </Stack>}
     </Stack>
    </React.Fragment>
   })}
   {!results.length&&<Empty title={t('لم نجد إجابة مطابقة','No matching answers')}
    detail={t('جرّب كلمة أقصر أو ابحث في كل الأقسام.','Try a shorter phrase or search all topics.')}
    action={<Button variant="outline" label={t('عرض كل الأسئلة','Show all questions')} onPress={reset}/>}/>}
  </Card>
  <Card gap={8}><Section title={t('محتاج مساعدة؟','Need more help?')}/>
   {actor.role==='parent'&&<Tile icon={MessageCircle} title={t('تواصل مع الإدارة','Contact the office')} onPress={()=>go('request',{sub:'support'})}/>}
   <Tile icon={icons.contact} title={t('قنوات التواصل','Contact options')} onPress={()=>go('contact')}/>
   {Platform.OS==='web'&&<Txt size={14} color={c.muted}>{t('للبحث اضغط F2، وللرجوع اضغط Esc.','Press F2 to search, Esc to go back.')}</Txt>}
  </Card>
 </Stack>
}
function serviceIcon({name,sub}:Route){
 if(name==='tools'&&sub==='zoomReview')return MessageCircle
 if(name==='enrollments'&&sub==='groups')return UsersRound
 if(name==='learning'){
  if(sub==='games')return Gamepad2
  if(sub==='board')return Presentation
  if(sub==='link')return Link2
 }
 return icons[name]
}

function ServiceGrid({items,p,quick=false}:{items:Hit[];p:Page;quick?:boolean}){
 const {width,fontScale,dir}=useLayout()
 const stacked=width<365||fontScale>1.22
 const full=fontScale>1.52 || width<310
 const columns=quick?1:width>=1340?3:width>=700?2:1
 return <Row wrap gap={9} style={{alignItems:'stretch'}}>
  {items.map(({route,title})=>{
   const Mark=serviceIcon(route),tone=accents[toneFor(route.name,route.sub)]
   const key=[route.name,route.sub].filter(Boolean).join('-')
   return <Touch key={key} testID={'service-'+key} accessibilityLabel={title} onPress={()=>p.go(route.name,route)}
    hoverStyle={{borderColor:tone.solid,backgroundColor:tone.soft}}
    style={{width:full?'100%':columns>1&&items.length<5?'100%':undefined,
     flexBasis:full||columns>1&&items.length<5?'100%':quick&&width>=900?'22%':'46%',flexGrow:1,flexDirection:stacked&&!full?'column':dir,
     minHeight:60,alignItems:'center',justifyContent:stacked&&!full?'center':'flex-start',gap:stacked?5:9,
     borderRadius:15,borderWidth:1,borderColor:quick?tone.soft:c.line,backgroundColor:quick?tone.soft:c.white,
     paddingHorizontal:8,paddingVertical:stacked?10:9}}>
     <View style={{backgroundColor:tone.solid,width:37,height:37,borderRadius:12,justifyContent:'center',alignItems:'center'}}>
      <Mark size={21} strokeWidth={2} color={c.onSolid}/>
     </View>
     <Txt weight="bold" size={width<380?14:15} color={tone.ink} align={stacked&&!full?'center':undefined}>{title}</Txt>
   </Touch>
  })}
 </Row>
}

export function Services(p:Page){
 const {t,go,route,demo,actor}=p,{wide,width}=useLayout()
 if(route.name==='settings')return <SettingsPage {...p}/>
 if(route.name==='help')return <Help {...p}/>
 if(route.name==='search')return <SearchPage {...p}/>
 const extra=secondaryServices(p)
 const groups=directory(p).map(({title,ids})=>{
  const items:Hit[]=ids.filter(id=>id!=='settings').map(id=>service(p,id))
  if(ids.includes('learning'))items.splice(1,0,...extra.filter(x=>x.route.name==='learning'))
  return {title,items}
 })
 const operations=extra.filter(x=>x.route.name!=='learning')
 if(operations.length)groups.splice(1,0,{title:t('متابعة وتشغيل','Operations'),items:operations})
 const columns=width>=1340?3:wide?2:1
 return <Stack gap={wide?22:16}>
  <Row wrap gap={8} style={{justifyContent:'space-between'}}>
   <Txt weight="bold" heading size={wide?22:18}>{t(...roleLabels[actor.role])}</Txt>
   {demo&&<Button label={t('تجربة حساب آخر','Try another role')} icon={UsersRound} variant="outline" compact onPress={()=>go('login')}/>}
  </Row>
  <Row gap={9} wrap>
   <Button label={t('ابحث عن خدمة','Find a service')} icon={Search} variant="primary" compact onPress={()=>go('search')} style={{flexGrow:1}}/>
   <Button label={t('الإعدادات','Settings')} icon={Settings} variant="outline" compact onPress={()=>go('settings')} style={{flexGrow:1}}/>
  </Row>
  <Row style={{alignItems:'flex-start'}} gap={wide?20:0}>
   {Array.from({length:columns},(_,i)=><Stack gap={19} key={i} style={{flex:1}}>
    {groups.filter((_,j)=>j%columns===i).map(group=><Stack key={group.title} gap={8}>
     <Txt weight="bold" size={18} heading>{group.title}</Txt>
     <ServiceGrid p={p} items={group.items}/>
    </Stack>)}
   </Stack>)}
  </Row>
  <Button onPress={p.signOut} icon={LogOut} label={t('تسجيل الخروج','Sign out')} variant="outline" disabled={p.busy}/>
 </Stack>
}
