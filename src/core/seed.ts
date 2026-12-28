import type {Academy, Actor, Entry, Evaluation, Lesson, Person, PlanItem, Role, Student} from './types'
import {termStart,termEnd,tuitionEntry} from '../billing/terms'
import { termMessage } from './termMessages'
import {clockAt,plusDays,weekday} from './time'

export function emptyAcademy():Academy {
 return {revision:0,students:[],people:[],lessons:[],evaluations:[],plan:[],tickets:[],registrations:[],notices:[],work:[],progress:[],subscriptions:[],entries:[]}
}
export const visitor:Actor={id:'guest',name:'',role:'visitor',studentIds:[]}
export function demoActor(role:Role,data:Academy):Actor {
 if(role==='visitor')return visitor
 if(role==='parent'){
   const siblings=data.tickets.filter(x=>x.kind==='link'&&x.submittedBy==='p1'&&x.status==='approved'&&x.linkedStudentId).map(x=>x.linkedStudentId!)
   return {role,id:'p1',name:'أسرة يونس',studentIds:[...new Set(['s1','s2',...siblings])].filter(id=>data.students.some(s=>s.id===id))}
 }
 const member=data.people.find(p=>p.active&&p.role===role)
 if(!member)return visitor
 return {role,id:member.id,name:member.name,studentIds:data.students.filter(s=>role!=='teacher'||s.teacherId===member.id).map(s=>s.id)}
}
// The local showcase uses fictional prices and no live payment destinations.
// Keep the underlying school fixture useful for imports without a fee policy.
export function createDemo(now=new Date()):Academy {
 const data=createSeed(now)
 const day=clockAt(now).date
 const sibling=data.subscriptions.find(s=>s.studentId==='s2')!
 sibling.start=termStart(day,'month')
 sibling.end=termEnd(sibling.start,'month')
 const first=data.subscriptions.find(s=>s.studentId==='s1')!
 data.entries.push(
   tuitionEntry(first,{mode:'next',cadence:'month',amount:'40000',currency:'EGP'},'m1',now.toISOString()),
   tuitionEntry(sibling,{mode:'current',cadence:'month',amount:'35000',currency:'EGP'},'m1',now.toISOString()),
   {id:'booking-demo-s2',kind:'bookingFees',authorId:'m1',studentId:'s2',createdAt:now.toISOString(),
    fields:{termId:sibling.id,start:sibling.start,end:sibling.end,sessions:String(sibling.sessions),
      activity:'online',currency:'EGP',permanent:'2500',minute:'100'}},
   // Leave room after the sibling's first weekly lesson for a priced
   // extension in the demo. Existing lessons still occupy their original seats.
   {id:'slot-t2-after-lesson',kind:'slot',authorId:'t2',staffId:'t2',createdAt:now.toISOString(),
    fields:{day:String(weekday(plusDays(day,1))),time:'16:30',duration:'30',active:'1'}},
   {id:'slot-t2-'+weekday(day),kind:'slot',authorId:'t2',staffId:'t2',createdAt:now.toISOString(),
    fields:{day:String(weekday(day)),time:'20:30',duration:'120',active:'1'}}
 )
 const applicant=data.students.find(student=>student.id==='s1')
 if(applicant?.branch)data.entries.push({
   id:'group-demo-1',kind:'groupApplicant',authorId:'m1',createdAt:now.toISOString(),
   fields:{branch:applicant.branch,name:applicant.name,phone:'00000000000',age:String(applicant.age??10),
     point:'سورة النبأ',reading:'yes',status:'open',pupilId:applicant.id}
 })
 // The first family's term predates pricing and does not carry an assumed debt.
 const notice=data.notices.find(n=>n.id==='n4')
 if(notice){
   notice.body='مثال توضيحي فقط · راجع سعر التجديد في الاشتراك. لا تحوّل أموالًا في النسخة التجريبية.'
   notice.bodyEn='Example only · Check the next renewal price in Subscription. Do not send money in the demo.'
 }
 return data
}

export function createSeed(now=new Date()):Academy {
 const current=clockAt(now),today=current.date
 const day=(n:number)=>plusDays(today,n)
 const stamp=(n:number)=>day(n)+'T10:30:00.000Z'
 const people:Person[]=[
  {id:'t1',name:'أحمد الخطيب',nameEn:'Ahmed El Khatib',active:true,role:'teacher'},
  {id:'t2',name:'مريم حمدي',nameEn:'Mariam Hamdi',active:true,role:'teacher'},
  {id:'a1',name:'هبة سامي',nameEn:'Heba Sami',active:true,role:'coordinator'},
  {id:'m1',name:'عمر حسني',nameEn:'Omar Hosny',active:true,role:'manager'}
 ]
 const students:Student[]=[
  {id:'s1',name:'يونس طارق',nameEn:'Younes Tarek',code:'810201',email:'family@example.invalid',teacherId:'t1',activity:'online',branch:'أونلاين',level:'المستوى الثالث',age:11},
  {id:'s2',name:'ليلى طارق',nameEn:'Leila Tarek',code:'810202',email:'family@example.invalid',teacherId:'t2',activity:'online',branch:'أونلاين',level:'المستوى الثاني',age:8},
  {id:'s3',name:'سليم طارق',nameEn:'Selim Tarek',code:'810203',email:'',teacherId:'t1',activity:'onsite',branch:'التجمع الأول',level:'المستوى الأول',age:6},
  {id:'s4',name:'عمر سيف',nameEn:'Omar Seif',code:'810204',email:'',teacherId:'t1',activity:'onsite',branch:'التجمع الأول',level:'المستوى الأول',age:7},
  {id:'s5',name:'نور مصطفى',nameEn:'Nour Mostafa',code:'810205',email:'',teacherId:'t2',activity:'online',branch:'أونلاين',level:'المستوى الرابع',age:13},
  {id:'s6',name:'بلال إياد',nameEn:'Bilal Eyad',code:'810206',email:'',teacherId:'t1',activity:'online',branch:'أونلاين',level:'المستوى الثالث',age:10}
 ]
 const lessons:Lesson[]=[], evaluations:Evaluation[]=[], plan:PlanItem[]=[], entries:Entry[]=[]
 const online=(studentId:string,offset:number,time:string,done=false)=>{
  const s=students.find(v=>v.id===studentId)!
  const lesson:Lesson={id:'ls-'+s.id+'-'+day(offset),studentIds:[studentId],teacherId:s.teacherId,activity:'online',title:'حلقة القرآن الكريم',titleEn:'Quran circle',date:day(offset),time,duration:30,status:done?'complete':'scheduled',meetingId:'DEMO-'+s.code.slice(-3)}
  lessons.push(lesson)
  return lesson
 }
 const weekly=(studentId:string,first:number,time:string)=>{
  for(let i=0;i<6;i++)online(studentId,first+Math.floor(i/2)*7+(i%2)*3,time)
 }
 const hour=Number(current.time.slice(0,2))
 const next=hour>=22?1:0
 const at=hour<16?'17:00':hour<19?'20:00':'22:00'
 weekly('s1',next,at)
 weekly('s2',1,'16:00')
 weekly('s5',0,'18:00')
 weekly('s6',0,'19:00')
 for(let i=0;i<4;i++)lessons.push({id:'onsite-'+i,teacherId:'t1',studentIds:['s3','s4'],title:'حلقة التأسيس',titleEn:'Reading foundations',date:day(i*7),time:'15:00',duration:60,status:'scheduled',activity:'onsite',location:'التجمع الأول · قاعة ٢'})
 for(const student of students.filter(s=>s.activity==='online')){
  const first=student.id==='s1',second=student.id==='s2'
  const surah=first?67:second?93:78
  for(let i=0;i<8;i++){
   const offset=-2-Math.floor(i/2)*7-(i%2)*3
   const lesson=online(student.id,offset,first?at:second?'16:00':student.id==='s5'?'18:00':'19:00',true)
   const absent=i===6&&!second
   evaluations.push({
    id:'ev-'+student.id+'-'+i,lessonId:lesson.id,studentId:student.id,teacherId:student.teacherId,attendance:absent?'excused':i===4?'late':'present',
    memorization:absent?0:i===0?10:9-(i%3),revision:absent?0:9-(i%2),tajweed:absent?0:8-(i%3),behavior:absent?0:10,
    assignment:{surah,from:1,to:first?5:4},review:{surah:first?78:112,from:1,to:first?10:4},
    notes:absent?'اعتذار مُسبق.':i===0?'أحسنت في الحفظ. راجع أحكام المدّ بهدوء قبل الحلقة القادمة.':'تقدّم طيب في التلاوة والمراجعة.',
    createdAt:stamp(offset),published:true,
    ...(i===0&&first?{marks:[{surah:67,ayah:2,word:3,status:'practice' as const},{surah:67,ayah:1,status:'mastered' as const}]}:{})
   })
  }
  for(let n=-2;n<7;n++)plan.push({id:'plan-'+student.id+'-'+day(n),studentId:student.id,date:day(n),kind:n<0?'revise':n%3===0?'memorize':n%3===1?'listen':'revise',passage:n>0&&n%3===2?{surah:first?78:112,from:1,to:first?10:4}:{surah,from:first?Math.max(1,1+5*Math.floor(n/3)):1,to:first?Math.max(5,5+5*Math.floor(n/3)):4},done:n<0})
 }
 for(const teacher of people.filter(p=>p.role==='teacher')){
   for(const index of [1,2,3,4,5,6]){
    const dow=weekday(day(index))
    entries.push({id:'slot-'+teacher.id+'-'+dow,kind:'slot',authorId:teacher.id,staffId:teacher.id,createdAt:stamp(-5),fields:{day:String(dow),time:index%2?'14:00':'20:30',duration:index===1?'30':'120',active:'1'}})
   }
 }
 entries.push({id:'material1',kind:'resource',authorId:'m1',createdAt:stamp(-7),fields:{title:'مصحف المدينة المنورة',description:'تصفّح الآيات وسوَر القرآن الكريم',url:'https://tanzil.net/',type:'link',approved:'1'}},
 {id:'shared1',kind:'shared',authorId:'t1',staffId:'t1',studentId:'s1',createdAt:stamp(-4),fields:{title:'مصحف المدينة المنورة',description:'تصفّح الآيات وسوَر القرآن الكريم',url:'https://tanzil.net/',type:'link',note:'استمع إلى سورة الملك قبل الحلقة.'}},
 {id:'msg1',kind:'message',authorId:'t1',staffId:'t1',studentId:'s1',createdAt:stamp(-1),fields:{title:'ورد الأسبوع',body:'أحسن يونس في المراجعة. نركّز هذا الأسبوع على المدود في سورة الملك.',required:'0'}})
 const subscriptions:Academy['subscriptions']=students.map(s=>({id:'sub-'+s.id,studentId:s.id,activity:s.activity,start:day(-14),end:day(15),sessions:8,status:'active'}))
 return {...emptyAcademy(),students,people,lessons,evaluations,plan,entries,
  notices:[
  {...termMessage(subscriptions[0],today.slice(0,7),'مثال توضيحي فقط · اشتراك الشهر ٤٠٠ جنيه. بعد السداد ارفع إيصالًا واحدًا للمراجعة.',
    'Example only · Monthly fee of EGP 400. After payment, submit one receipt for review.',new Date(stamp(-3)),'n4'),read:true},
  {id:'n1',studentId:'s1',title:'تقرير الحلقة جاهز',titleEn:'Your lesson report is ready',body:'أضاف المعلم تقييمك وآيات المراجعة للحلقة المقبلة.',bodyEn:'Your teacher posted feedback and the next review passage.',date:day(-2),read:false,route:{name:'report',id:'ev-s1-0'}},
  {id:'n2',studentId:'s1',title:'خطة حفظ هذا الأسبوع',titleEn:'This week’s plan',body:'ابدأ بأول خمس آيات من سورة الملك.',bodyEn:'Start with the first five verses of Al-Mulk.',date:day(-2),read:true,route:{name:'plan'}},
  {id:'n3',studentId:'s2',title:'خطة سورة الضحى',titleEn:'Your Ad-Duha plan',body:'راجعي أول أربع آيات مع المعلمة.',bodyEn:'Review the first four verses with your teacher.',date:day(-1),read:false,route:{name:'plan'}}],
  subscriptions,
  tickets:[{id:'req1',kind:'change',studentId:'s5',lessonId:'ls-s5-'+day(3),message:'يتعارض موعد الحلقة مع تدريب المدرسة.',requestedDate:day(4),requestedTime:'20:30',changeType:'temporary',createdAt:stamp(-1),submittedBy:'p2',status:'pending'}],
  registrations:[{id:'reg1',name:'سارة كريم',guardian:'كريم عادل',age:9,phone:'00000000000',email:'',activity:'online',level:'مبتدئ',branch:'أونلاين',notes:'نفضّل معلمة في الفترة المسائية.',preferredDays:['الأحد','الأربعاء'],preferredTime:'18:00',createdAt:stamp(-1),status:'pending'}],
  work:[{id:'job1',staffId:'a1',date:today,title:'متابعة طلبات الالتحاق',body:'مراجعة المواعيد المتاحة للطلاب الجدد.',completed:false,createdAt:stamp(-1)}]
 }
}
