import React from 'react'
import {ActivityIndicator,I18nManager,Image,Platform,Text,View} from 'react-native'
import {SafeAreaProvider,SafeAreaView,initialWindowMetrics} from 'react-native-safe-area-context'
import {StatusBar} from 'expo-status-bar'
import {useFonts} from 'expo-font'
import {IBMPlexSansArabic_400Regular} from '@expo-google-fonts/ibm-plex-sans-arabic/400Regular'
import {IBMPlexSansArabic_500Medium} from '@expo-google-fonts/ibm-plex-sans-arabic/500Medium'
import {IBMPlexSansArabic_700Bold} from '@expo-google-fonts/ibm-plex-sans-arabic/700Bold'
import {NotoNaskhArabic_400Regular} from '@expo-google-fonts/noto-naskh-arabic/400Regular'
import {useSession} from './src/core/session'
import {Frame} from './src/shell/Frame'
import {useAppearance} from './src/ui/scheme'
import {Appearance,Button,Language,NoticeBox,Stack,Txt,c} from './src/ui'
import {useAppUpdates} from './src/updates'
import {cancelLessonReminders,useLessonReminders} from './src/reminders'
import type {T} from './src/core/types'

if(Platform.OS!=='web'){
 I18nManager.allowRTL(false)
 I18nManager.swapLeftAndRightInRTL(false)
}

class ScreenBoundary extends React.Component<{children:React.ReactNode;t:T;exit:()=>void},{failed:boolean;retry:number}>{
 state={failed:false,retry:0}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  const {t,exit}=this.props
  return this.state.failed?<Stack style={{flex:1,padding:26,alignItems:'center',justifyContent:'center',width:'100%',maxWidth:560,alignSelf:'center'}}>
    <NoticeBox tone="error" text={t('تعذّر عرض الصفحة. يمكنك الرجوع للرئيسية أو تسجيل الخروج.','This screen couldn’t be displayed. Go home or sign out.')}/>
    <Button label={t('العودة للرئيسية','Back to home')} onPress={()=>{
      if(Platform.OS==='web')window.history.replaceState(null,'',window.location.pathname+window.location.search)
      this.setState(state=>({failed:false,retry:state.retry+1}))
    }}/>
    <Button variant="text" label={t('تسجيل الخروج','Sign out')} onPress={exit}/>
   </Stack>:<React.Fragment key={this.state.retry}>{this.props.children}</React.Fragment>
 }
}
// A suspended screen loses its interactive layout effects while preserving
// local draft fields if the service confirms the same records are accessible.
function VerifiedFrame({session}:{session:ReturnType<typeof useSession>}){
 if(session.accessCheck)throw session.accessCheck
 return <Frame session={session}/>
}
function Academy(){
 useAppUpdates()
 const s=useSession(cancelLessonReminders)
 const {lang,t}=s
 const scheme=useAppearance(s.theme)
 useLessonReminders(s)
 const [fonts,failed]=useFonts({Awtad:IBMPlexSansArabic_400Regular,AwtadMedium:IBMPlexSansArabic_500Medium,AwtadBold:IBMPlexSansArabic_700Bold,AwtadQuran:NotoNaskhArabic_400Regular})
 const loading=!s.ready||!fonts&&!failed
 return <Appearance.Provider value={scheme}><Language.Provider value={lang}>
  <SafeAreaView style={[{flex:1,backgroundColor:loading?c.nav:c.white},Platform.OS!=='web'?{direction:'ltr'}:null]}>
   <StatusBar style={loading||scheme==='dark'?'light':'dark'}/>
   {loading?<View style={{flex:1,alignItems:'center',justifyContent:'center',padding:28,gap:19}}>
    <Image source={require('./assets/icon.png')} resizeMode="contain" style={{width:105,height:105}}/>
    <Text style={{fontFamily:fonts?'AwtadBold':undefined,color:c.onNav,fontSize:26,textAlign:'center'}}>{t('أكاديمية أوتاد','Awtad Academy')}</Text>
    {s.blocked?<Stack style={{maxWidth:490}}>
     <NoticeBox tone="error" text={s.demo?t('تعذّر فتح البيانات المحفوظة. اسمح بالتخزين وتأكد من وجود مساحة كافية.','Check device storage space and allow site storage, then retry.'):t('تعذّر الاتصال بالأكاديمية. افحص الإنترنت وأعد المحاولة.','The academy is unreachable. Check your connection and retry.')}/>
     <Button label={t('إعادة المحاولة','Retry')} onPress={s.retry} variant="soft"/>
    </Stack>:<ActivityIndicator color="#F7D999" size="large" accessibilityLabel={t('جارٍ التحميل','Loading')}/>}
   </View>:<ScreenBoundary t={t} exit={s.logout}>
     <React.Suspense fallback={<View style={{flex:1,alignItems:'center',justifyContent:'center',gap:12}}>
       <ActivityIndicator color={c.primary} size="large"/>
       <Txt color={c.forest} accessibilityRole="alert">{t('نتحقق من السجلات المتاحة لحسابك…','Checking access to your records…')}</Txt>
     </View>}>
       <VerifiedFrame session={s}/>
     </React.Suspense>
   </ScreenBoundary>}
  </SafeAreaView>
 </Language.Provider></Appearance.Provider>
}
export default function App(){
 return <SafeAreaProvider initialMetrics={initialWindowMetrics}><Academy/></SafeAreaProvider>
}
