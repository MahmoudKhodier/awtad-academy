import React,{useRef,useState,useEffect,useLayoutEffect} from 'react'
import {ActivityIndicator,View,ScrollView,Platform,Keyboard,KeyboardAvoidingView} from 'react-native'
import {ArrowLeft,ArrowRight,Bell,ChevronLeft,ChevronRight,CheckCircle2,CircleAlert,HelpCircle,Languages,LogOut,Search,Settings,UsersRound} from 'lucide-react-native'
import type {Route,RouteName,ScreenProps} from '../core/types'
import {useJourney,rootFor,label,roleLabels} from '../core/navigation'
import type {Session} from '../core/session'
import type {LearningTab} from '../learning'
import {ActivityAccent,accents,toneFor,Button,Row,Stack,Touch,Txt,c,useLayout} from '../ui'
import {pick} from '../ui/palette'
import {Brand} from '../ui/Art'
import {albumRoute} from '../community/training'
import {pendingAcknowledgements} from '../community/model'
import {clearCatalogDrafts} from '../catalog'
import {clearRequestDrafts} from '../requests'
import {RequirementGate} from '../requirements'
import {cancelLessonReminders} from '../reminders'
import {Avatar} from '../family/Avatar'
import {display} from '../family/model'
import {icons,nav,side,highlighted,tabLabel,pageTitle} from './directory'
import {Content} from './Content'
import {useListReturn} from './useListReturn'
import {IntakeDraftScope} from '../office/intakeDrafts'

type FrameProps={p:ScreenProps;s:Session;signOut:()=>void;backVisible:boolean;locked:boolean}
const web=Platform.OS==='web'
const maxWidth=1150
function Side({p,s,locked,signOut}:FrameProps){
 const {actor,lang,t,route,go,student,demo}=p
 const {dir,ar,width,height}=useLayout()
 const items=side[actor.role]
 const compactRail=height<830 || items.length>=10
 const chosen=highlighted(route.name,[...items,'help','settings'])
 const roleName=t(...roleLabels[actor.role])
 const user=student?display(student,lang):actor.role==='visitor'?t('زائر','Visitor'):display(p.data.people.find(x=>x.id===actor.id),lang)
 const Arrow=ar?ChevronLeft:ChevronRight
 const link=(name:RouteName,index:number)=>{
   const Mark=icons[name],selected=name===chosen,tone=accents[toneFor(name)]
   const title=name==='home'?tabLabel(t,name):label(t,name)
   return <Touch key={name} accessibilityLabel={title} accessibilityState={{selected}} {...(web&&selected?{'aria-current':'page' as const}:{})} onPress={()=>go(name)} testID={'side-'+name}
    style={{flexDirection:dir,alignItems:'center',borderRadius:13,gap:12,minHeight:compactRail?44:48,paddingHorizontal:14,paddingVertical:7,backgroundColor:selected?c.white:'transparent'}}
    hoverStyle={{backgroundColor:selected?tone.soft:'#2B4066'}}>
     <View style={ar&&name==='login'?{transform:[{scaleX:-1}]}:undefined}><Mark color={selected?tone.solid:tone.light} size={21} strokeWidth={selected?2.4:1.95}/></View>
     <Txt weight={selected?'bold':'medium'} color={selected?tone.ink:'#F2F5FF'} size={16} style={{flex:1}}>{title}</Txt>
     {selected&&<View style={{width:5,height:20,borderRadius:5,backgroundColor:tone.solid}}/>}
   </Touch>
 }
 return <View style={{width:width<1160?224:248,backgroundColor:c.nav}} {...(web?{role:'navigation' as const}:{})} accessibilityLabel={t('القائمة الرئيسية','Main navigation')}>
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1,paddingHorizontal:14,paddingVertical:compactRail?17:22,gap:compactRail?11:15}}>
   <View style={{paddingHorizontal:9}}><Brand dark/></View>
   <View style={{height:1,backgroundColor:'#3D4F6C'}}/>
   {locked?<Button label={t('تسجيل الخروج','Sign out')} variant="soft" icon={LogOut} onPress={signOut} disabled={s.busy}/>:<>
    <Stack gap={4}>{items.map(link)}</Stack>
    <View style={{flexGrow:1}}/>
    <Stack gap={3}>
     {actor.role!=='visitor'&&link('help',0)}
     {link('settings',0)}
    </Stack>
    <Touch onPress={()=>go(student?'family':actor.role==='visitor'?'login':'settings')} accessibilityLabel={[(student?t('حساب الأسرة','Family account'):t('الحساب','Account')),user,actor.role==='visitor'?'':roleName].filter(Boolean).join(' ')}
     style={{flexDirection:dir,alignItems:'center',gap:10,paddingHorizontal:6,borderTopWidth:1,borderTopColor:'#3D4F6C',paddingTop:18}}>
      {student?<Avatar student={student} demo={demo} size={40}/>:<UsersRound size={28} color="#F3D695"/>}
      <Stack gap={0} style={{flex:1}}>
       <Txt color={c.onNav} size={15} weight="bold">{user}</Txt>
       {actor.role!=='visitor'&&<Txt color="#C3D5F2" size={12}>{' '+roleName}</Txt>}
      </Stack><Arrow color="#C3D5F2" size={18}/>
    </Touch>
   </>}
  </ScrollView>
 </View>
}

function Bottom({p}:FrameProps){
 const {actor,route,t,go}=p
 const {dir,width,ar}=useLayout()
 const items=nav[actor.role],active=highlighted(route.name,items)
 return <View style={{flexDirection:dir,paddingTop:4,paddingBottom:4,paddingHorizontal:3,borderTopWidth:1,borderTopColor:pick('#C7D1DE','#33445A'),backgroundColor:c.white,justifyContent:'center'}}
  accessibilityLabel={t('التنقل الرئيسي','Main navigation')} {...(web?{role:'navigation' as const}:{})}>
  {items.map(item=>{
    const Icon=icons[item],selected=item===active,tone=accents[toneFor(item)]
    return <Touch key={item} testID={'tab-'+item} onPress={()=>go(item)}
     accessibilityLabel={tabLabel(t,item)} accessibilityState={{selected}} {...(web&&selected?{'aria-current':'page' as const}:{})}
     style={{flex:1,alignItems:'center',justifyContent:'center',minHeight:56,maxWidth:152,borderRadius:14,paddingVertical:3,gap:2}}
     hoverStyle={{backgroundColor:c.pale}}>
     <View style={{backgroundColor:selected?tone.solid:'transparent',borderRadius:12,width:49,height:30,alignItems:'center',justifyContent:'center',
       transform:ar&&item==='login'?[{scaleX:-1}]:undefined}}>
      <Icon size={22} color={selected?c.onSolid:tone.solid} strokeWidth={selected?2.4:2}/>
     </View>
     <Txt color={selected?tone.ink:c.ink} weight={selected?'bold':'medium'} size={width<365?12:13} align="center">{tabLabel(t,item)}</Txt>
    </Touch>
  })}
 </View>
}

function Top({p,s,signOut,backVisible,locked}:FrameProps){
 const {t,lang,student,actor,route,back,go,demo}=p
 const {dir,ar,desktop,wide,width,fontScale}=useLayout()
 const main=route.name===rootFor(actor.role).name
 const Back=ar?ArrowRight:ArrowLeft
 const unread=student?p.data.notices.filter(n=>n.studentId===student.id&&!n.read).length:0
 const pageTone=accents[toneFor(route.name,route.sub)]
 const title=locked?t('رسالة تتطلب القراءة','Message to read'):albumRoute(route)?t('صور التمارين','Training photos'):pageTitle(p)
 const langSwitch=()=>s.language(ar?'en':'ar')
 const switcher=ar?'English':'العربية'
 // Keep labels at the standard size. At high text scaling prefer a larger
 // touch target and the icon over squeezing the title into a narrow column.
 const compactBrand=width<320||width<355&&(!ar||fontScale>1.04)||width<400&&fontScale>1.18
 const captions=!wide&&width>=320&&fontScale<=1.15
 return <View style={{backgroundColor:c.white,borderBottomWidth:1,borderBottomColor:c.line}}>
  <View style={{maxWidth:maxWidth+(desktop?64:32),width:'100%',alignSelf:'center',flexDirection:dir,minHeight:desktop?78:62,paddingHorizontal:desktop?32:width<360?10:16,paddingVertical:8,alignItems:'center',gap:wide?12:5}}>
   {!locked&&!desktop&&main?<Brand small symbol={compactBrand}/>:
   <Row gap={12} style={{flex:1}}>
    {backVisible&&!locked&&<Touch accessibilityLabel={t('الرجوع','Back')+(web&&desktop?' Esc':'')} {...(web?{'aria-keyshortcuts':'Escape'}:{})} onPress={back} testID="page-back" style={{flexDirection:dir,gap:5,alignItems:'center',justifyContent:'center',minWidth:44,paddingHorizontal:wide?12:7,backgroundColor:c.pale,borderRadius:12,minHeight:44}}>
     <Back size={18} color={c.forest}/>{(wide||width>=360||captions)&&<Txt weight="medium" size={14} color={c.forest}>{t('الرجوع','Back')}</Txt>}
     {desktop&&web&&<Txt aria-hidden size={13} color={c.muted}>{' Esc'}</Txt>}
    </Touch>}
    <Row gap={8} style={{flexShrink:1}}>
     {!main&&<View style={{width:4,height:desktop?26:19,borderRadius:4,backgroundColor:pageTone.solid}}/>}
     <Txt weight="bold" color={pageTone.ink} heading size={desktop?24:wide?21:17}>{title}</Txt>
    </Row>
   </Row>}
   {!desktop&&main&&<View style={{flex:1}}/>}
   {!locked&&demo&&(main||wide)&&<Touch testID="demo-roles" onPress={()=>go('login')} accessibilityLabel={t(wide?'حساب تجريبي · تبديل':'تجربة · تغيير الحساب التجريبي','Switch demo account')}
    style={{flexDirection:dir,alignItems:'center',justifyContent:'center',borderRadius:13,gap:7,paddingHorizontal:wide?12:7,minHeight:44,minWidth:44,backgroundColor:c.cream,flexShrink:wide?1:0}} hoverStyle={{backgroundColor:pick('#FFE9BC','#4A3B1C')}}>
    {wide&&<UsersRound size={18} color={c.amber}/>}
    <Txt weight="medium" color={c.amber} size={wide?14:13} align="center">{wide?t('حساب تجريبي · تبديل','Switch demo account'):t('تجربة','Demo')}</Txt>
   </Touch>}
   {!locked&&(main||wide)&&<Touch onPress={()=>go('search')} testID="quick-search" accessibilityLabel={t('البحث','Search')+(web&&wide?' F2':'')} {...(web?{'aria-keyshortcuts':'F2'}:{})}
    style={{flexDirection:wide?dir:'column',alignItems:'center',justifyContent:'center',borderRadius:12,minHeight:44,minWidth:44,paddingHorizontal:wide?11:1,gap:wide?7:0,backgroundColor:wide?c.pale:'transparent'}} hoverStyle={{backgroundColor:c.mint}}>
     <Search color={c.forest} size={20}/>{(wide||captions)&&<Txt size={wide?14:12} weight="medium" color={c.forest}>{t('البحث','Search')}</Txt>}
     {wide&&web&&<Txt aria-hidden size={13} color={c.muted}>{' F2'}</Txt>}
   </Touch>}
   {!locked&&!!student&&(main||wide)&&<Touch testID="notices" accessibilityLabel={(captions?t('تنبيهات ','Alerts '):t('الإشعارات ','Notifications '))+(unread>9?'9+ · ':'')+unread+t(' غير مقروءة',' unread')}
    onPress={()=>go('notices')} style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:12}} hoverStyle={{backgroundColor:c.pale}}>
    <Bell size={21} color={accents.messages.solid}/>
    {captions&&<Txt size={12} weight="medium" color={accents.messages.ink}>{t('تنبيهات','Alerts')}</Txt>}
    {unread>0&&<View style={{position:'absolute',top:captions?-5:0,right:0,borderRadius:10,backgroundColor:c.danger,height:18,minWidth:18,alignItems:'center',justifyContent:'center'}}>
      <Txt color={c.onSolid} weight="bold" align="center" size={12} style={{lineHeight:18}}>{' '+(unread>9?'9+':unread)}</Txt>
    </View>}
   </Touch>}
   {!locked&&!desktop&&main&&actor.role==='visitor'&&<Touch testID="visitor-settings" accessibilityLabel={t('الإعدادات','Settings')} onPress={()=>go('settings')}
    style={{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center',borderRadius:12}} hoverStyle={{backgroundColor:c.pale}}>
     <Settings color={c.forest} size={20}/>
   </Touch>}
   <Touch testID="language" accessibilityLabel={switcher} accessibilityLanguage={ar?'en':'ar'} onPress={langSwitch} style={{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center',flexDirection:dir,borderRadius:12,gap:7,paddingHorizontal:wide?9:3}} hoverStyle={{backgroundColor:c.pale}}>
    {wide&&<Languages size={19} color={c.primary}/>}<Txt color={c.primary} weight="bold" size={wide?14:13}>{switcher}</Txt>
   </Touch>
   {locked&&!desktop&&<Button label={t('خروج','Exit')} compact variant="outline" onPress={signOut} disabled={s.busy}/>}
  </View>
 </View>
}
function Feedback({s}:{s:Session}){
 const {t,error,collision,busy}=s
 if(!error&&!collision)return null
 return <View style={{backgroundColor:collision?c.cream:c.red}} testID="session-feedback">
  <Row wrap style={{maxWidth:maxWidth,width:'100%',alignSelf:'center',paddingVertical:10,paddingHorizontal:16}}>
   <CircleAlert color={collision?c.amber:c.danger} size={20}/>
   <Txt size={15} accessibilityRole="alert" color={collision?c.amber:c.danger} style={{flexGrow:1,flexBasis:180}}>{error||t('تم تعديل البيانات، راجع آخر تحديث.','The data changed. Review the latest version.')}</Txt>
   {collision?<Button compact label={t('مراجعة التحديث','Review update')} onPress={s.loadFresh} disabled={busy}/>:
    <Button variant="text" compact label={t('إغلاق','Dismiss')} onPress={s.clear}/>}
  </Row>
 </View>
}

export function Frame({session:s}:{session:Session}){
 const journey=useJourney(s.actor.role)
 const {actor,t,lang,student,notice}=s
 const {desktop,dir,width,height}=useLayout()
 const scroller=useRef<ScrollView>(null)
 const [keyboard,setKeyboard]=useState(false)
 const [draft,setDraft]=useState<{key:string;image:string}>()
 const [signingOut,setSigningOut]=useState(false)
 const leaving=useRef(false)
 const viewCurrent=()=>!leaving.current&&journey.isCurrent()&&s.viewCurrent()
 const identity=JSON.stringify([s.demo,actor.role,actor.id,s.viewVersion])
 const lastActor=useRef(identity)
 const required=useMemoRequired(s)
 const route=required?{name:'messages' as const,id:required.id}:journey.route
 const routeKey=JSON.stringify([identity,student?.id,route])
 const listReturn=useListReturn(scroller,route,JSON.stringify([identity,student?.id]),routeKey)
 // A study mode is local navigation. Keep the original route and assignment
 // mounted, so switching tools never resets the chosen passage or navigation history.
 const [study,setStudy]=useState<{key:string;tab:LearningTab}>()
 const displayed:Route=route.name==='learning' && study?.key===routeKey ? {...route,sub:study.tab} : route
 const scrollTop=()=>scroller.current?.scrollTo({x:0,y:0,animated:false})
 useEffect(()=>{
  if(web)return
  const on=Keyboard.addListener('keyboardDidShow',()=>setKeyboard(true))
  const off=Keyboard.addListener('keyboardDidHide',()=>setKeyboard(false))
  return ()=>{on.remove();off.remove()}
 },[])
 useLayoutEffect(()=>{
   if(identity!==lastActor.current){
     lastActor.current=identity
     clearRequestDrafts();clearCatalogDrafts();setDraft(undefined)
   }
   if(route.name!=='messages'||route.sub!=='board')setDraft(undefined)
   setStudy(previous=>previous?.key===routeKey?previous:undefined)
   if(!web)Keyboard.dismiss()
 },[routeKey])
 useEffect(()=>{
  if(!web)return
  document.documentElement.lang=lang
  const title=albumRoute(route)?t('صور التمارين','Training photos'):pageTitle({route:displayed,t,actor})
  document.title=title+' · '+t('أوتاد','Awtad')
 },[lang,routeKey,displayed.sub])
 // A successful save can replace the data snapshot while this visit is
 // still current. A delayed completion after Back must not redirect a user.
 const mayNavigate=()=>!required && !leaving.current && journey.isCurrent()
 const move:ScreenProps['go']=(name,params)=>{
   if(mayNavigate())journey.go(name,params)
 }
 const back=()=>mayNavigate() && journey.back()
 const share=(image:string,id:string)=>{
  if(!mayNavigate()||actor.role!=='parent'||id!==student?.id)return
  setDraft({key:JSON.stringify([identity,id]),image})
  move('messages',{sub:'board',id})
 }
 const signOut=async()=>{
   if(s.busy||leaving.current)return
   leaving.current=true
   setSigningOut(true)
   let warning=false
   try{
    await cancelLessonReminders().catch(()=>{warning=true})
    await s.logout()
    if(warning)s.setError(t('تعذّر إلغاء بعض التذكيرات. راجع إعدادات الإشعارات.','Could not cancel some reminders. Check notification settings.'))
   }finally{leaving.current=false;setSigningOut(false)}
 }
 const save:ScreenProps['save']=(changes,attachment)=>viewCurrent()?s.save(changes,attachment):Promise.resolve(false)
 const readLibraryFile:ScreenProps['readLibraryFile']=async(id,key)=>{
   if(!viewCurrent())return
   const contents=await s.readLibraryFile(id,key)
   return viewCurrent()?contents:undefined
 }
 const p:ScreenProps={openings:s.openings,guardian:s.guardian,push:s.push,integration:s.integration,accounts:s.accounts,insights:s.insights,lang,t,route,go:move,back,data:s.data,actor,student,save,readLibraryFile,selectStudent:s.selectStudent,busy:s.busy||signingOut,demo:s.demo,toast:s.toast}
 const bar={p:{...p,route:displayed},s,signOut,backVisible:journey.showBack&&route.name!==rootFor(actor.role).name,locked:!!required}
 const pad=desktop?32:width>=700?24:width<360?12:16
 const boardImage=draft?.key===JSON.stringify([identity,route.id])&&student?.id===route.id?draft?.image:undefined
 return <KeyboardAvoidingView style={{flex:1,flexDirection:dir,backgroundColor:c.bg}} behavior={Platform.OS==='ios'?'padding':undefined}>
  {desktop&&<Side {...bar}/>}
  <View style={{flex:1,minWidth:0}}>
   <Top {...bar}/>
   <Feedback s={s}/>
   <View style={{flex:1,minHeight:0}}>
    <ScrollView ref={scroller} {...listReturn} testID="main-scroll" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{flexGrow:1,paddingHorizontal:pad,paddingTop:desktop?25:width<355&&route.name==='today'&&actor.role==='parent'?8:16,paddingBottom:36}}>
     <View style={{maxWidth,width:'100%',alignSelf:'center',minWidth:0}} {...(web?{role:'main' as const}:{})}>
       <ActivityAccent.Provider value={toneFor(displayed.name,displayed.sub)}>
       <RequirementGate p={p} refresh={s.refresh}>
        <IntakeDraftScope owner={JSON.stringify([identity,actor.branchScope])}>
        <Content key={routeKey} {...p} routeCurrent={journey.isCurrent} onLearningTab={tab=>setStudy({key:routeKey,tab})} session={{...s,viewCurrent}} signOut={signOut} reset={journey.reset} scrollTop={scrollTop} share={share} boardImage={boardImage} onBoardConsumed={()=>setDraft(undefined)}/>
        </IntakeDraftScope>
       </RequirementGate>
       </ActivityAccent.Provider>
     </View>
    </ScrollView>
    {!!notice&&<View pointerEvents="none" style={{position:'absolute',bottom:13,left:14,right:14,alignItems:'center'}}>
      <Row style={{maxWidth:600,backgroundColor:c.nav,borderRadius:17,paddingHorizontal:17,paddingVertical:12}}>
       <CheckCircle2 color="#CBF3D7" size={20}/>
       <Txt color={c.onNav} size={15} accessibilityLiveRegion="polite">{notice}</Txt>
      </Row>
    </View>}
   </View>
   {!desktop&&!keyboard&&!required&&<Bottom {...bar}/>}
  </View>
 </KeyboardAvoidingView>
}
function useMemoRequired(s:Session){
 return React.useMemo(()=>s.actor.role==='visitor'?undefined:pendingAcknowledgements(s.data,s.actor)[0],[s.data,s.actor])
}
