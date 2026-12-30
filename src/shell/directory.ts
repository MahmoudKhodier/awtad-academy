import {
 Activity,AlarmClock,Bell,BookOpen,BookOpenCheck,Building2,CalendarClock,CalendarDays,CalendarOff,
 CalendarPlus,ChartNoAxesCombined,CheckCheck,CircleHelp,ClipboardCheck,ContactRound,CreditCard,
 Files,FileText,GraduationCap,Handshake,House,Inbox,Landmark,LayoutGrid,LibraryBig,ListChecks,
 KeyRound,LockKeyhole,LogIn,Mail,MessageCircle,NotebookPen,ReceiptText,RotateCcw,Search,Settings,ShieldCheck,
 Star,UserPlus,UserRound,UserRoundCheck,UsersRound,Wallet, type LucideIcon,
} from 'lucide-react-native'
import type {Role,RouteName,ScreenProps,T} from '../core/types'
import {label,canOpen} from '../core/navigation'
export const icons:Record<RouteName,LucideIcon>={
 today:House,home:House,programs:LayoutGrid,program:BookOpen,login:LogIn,activate:KeyRound,register:UserPlus,registered:CheckCheck,
 about:Building2,privacy:ShieldCheck,refund:RotateCcw,contact:Mail,help:CircleHelp,search:Search,settings:Settings,
 rules:FileText,schedule:CalendarDays,lesson:CalendarClock,excuse:CalendarOff,change:CalendarClock,
 plan:ListChecks,reports:ChartNoAxesCombined,report:FileText,family:UsersRound,profile:UserRound,link:UserPlus,
 email:Mail,learning:BookOpen,notices:Bell,subscriptions:CreditCard,request:Files,attendance:UserRoundCheck,
 roster:GraduationCap,student:ContactRound,evaluate:BookOpenCheck,work:ListChecks,requests:Inbox,enrollments:UserPlus,
 oversight:Activity,staff:UsersRound,staffReport:FileText,createSession:CalendarPlus,payments:ReceiptText,payroll:Wallet,
 finance:Landmark,messages:MessageCircle,library:LibraryBig,faculty:ContactRound,availability:CalendarClock,quality:Star,
 tools:LayoutGrid,archive:Files
}
export const nav:Record<Role,RouteName[]>={
 parent:['today','schedule','learning','messages','tools'],
 teacher:['today','schedule','roster','messages','tools'],
 coordinator:['today','requests','schedule','work','tools'],
 manager:['today','oversight','requests','staff','tools'],
 visitor:['home','programs','login','contact','help']
}
export const side:Record<Role,RouteName[]>={
 parent:['today','schedule','plan','learning','reports','messages','payments','request','subscriptions','tools'],
 teacher:['today','schedule','roster','reports','messages','learning','library','availability','tools'],
 coordinator:['today','requests','enrollments','work','schedule','roster','messages','payments','tools'],
 manager:['today','oversight','staff','work','requests','enrollments','schedule','messages','finance','tools'],
 visitor:['home','programs','login','about','contact','help']
}
export function tabLabel(t:T,name:RouteName){
 switch(name){
 case 'home':return t('الرئيسية','Home')
 case 'programs':return t('الأنشطة','Programs')
 case 'learning':return t('المصحف','Quran')
 case 'messages':return t('الرسائل','Inbox')
 case 'requests':return t('الطلبات','Requests')
 case 'work':return t('المهام','Tasks')
 case 'staff':return t('الفريق','Staff')
 case 'login':return t('الدخول','Sign in')
 case 'contact':return t('تواصل','Contact')
 case 'tools':return t('الخدمات','Services')
 default:return label(t,name)
 }
}
export function pageTitle({route,t,actor}:Pick<ScreenProps,'route'|'t'|'actor'>){
 const {name,sub}=route
 if(name==='contact'&&sub==='familySignIn')return t('دخول الأسرة','Family sign-in')
 if(name==='learning'&&sub==='games')return t('ألعاب الحفظ','Memory games')
 if(name==='learning'&&sub==='link')return t('ربط الآيات','Link ayahs')
 if(name==='learning'&&sub==='board')return t('السبورة الذكية','Whiteboard')
 if(name==='learning'&&sub==='listen')return t('الاستماع للورد','Listen to your passage')
 if(name==='change'&&actor.role!=='parent')return t('اختر موعدًا','Select a time')
 if(name==='work'&&sub==='insights')return t('التقارير الدورية','Periodic reports')
 if(name==='requests'&&sub==='postponements')return t('التأجيلات والتعويض','Postponements & makeups')
 if(name==='tools'&&sub==='zoomReview')return t('توضيحات حضور زووم','Zoom attendance questions')
 if(name==='enrollments'&&sub==='groups')return t('الحلقات الجماعية','Group circles')
 if(name==='tools'&&sub==='connections')return t('ربط الخدمات','Connections')
 if(name==='staff'&&sub==='accounts')return t('الحسابات والدعوات','Accounts and invitations')
 if(name==='staff'&&sub==='import')return t('إضافة من Excel','Add from Excel')
 if(name==='staff'&&sub==='requirements')return t('تحديث بيانات المعلمين','Teacher updates')
 if(name==='messages'&&sub==='assignments')return t('المهام والكتب','Tasks and books')
 if(name==='schedule'&&sub==='open')return t('المواعيد الشاغرة','Open times')
 return label(t,name)
}
export function highlighted(name:RouteName,items:RouteName[]){
 if(items.includes(name))return name
 const within:Partial<Record<RouteName,RouteName>>={lesson:'schedule',excuse:'schedule',change:'schedule',createSession:'schedule',attendance:'schedule',evaluate:'schedule',student:'roster',report:'reports',staffReport:'staff',program:'programs',register:'programs',registered:'programs'}
 return items.includes(within[name]!)?within[name]:items.includes('tools')?'tools':undefined
}
export function directory(p:ScreenProps){
 const {actor,t}=p
 const group=(title:string,...ids:RouteName[])=>({title,ids:ids.filter(v=>canOpen(actor.role,v))})
 const profile=actor.role==='parent'?group(t('حساب الأسرة','Family account'),'family','profile','link','email'):group(t('العمل والحسابات','Staff and finance'),'faculty','payroll','finance','payments')
 return [
  ...(actor.role==='parent'?[
   group(t('متابعة الأسرة','Family updates'),'payments','subscriptions','reports','request'),
   group(t('التعلّم','Study'),'learning','plan','library','quality'),
   group(t('التواصل','Communication'),'messages','notices')
  ]:[
   group(t('العمل والمتابعة','Daily operations'),'today','work','oversight','staff','requests','enrollments','messages','roster','reports','quality'),
  ]),
  group(t('الحلقات','Lessons'),'schedule','change','excuse','availability','createSession'),
  ...(actor.role!=='parent'?[group(t('التعلّم','Teaching tools'),'learning','library')]:[]),
  profile,group(t('الأكاديمية والمساعدة','Academy and help'),'home','programs','contact','about','help','rules','privacy','refund','settings'),
 ].filter(g=>g.ids.length)
}
