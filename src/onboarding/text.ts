import {locale} from '../core/time.ts'
import type {Lang, T} from '../core/types'
import {groupCode} from './activation.ts'
import type {Invite} from './client'
import {fieldNames, whatsappNumber} from './columns.ts'
import type {Concern, Note, Problem} from './plan'

export const roleTitle = (t:T,role:Invite['role']) => ({
  parent:t('أسرة','Family'),teacher:t('معلم','Teacher'),coordinator:t('إداري','Coordinator'),manager:t('مدير','Manager'),
})[role]

export const inviteLink = (invite:Pick<Invite,'secret'>,base:string|undefined) => base && base.replace(/#.*$/,'')+'#activate/'+groupCode(invite.secret)
export const inviteDay = (invite:Pick<Invite,'expires'>,lang:Lang) =>
  new Intl.DateTimeFormat(locale(lang),{timeZone:'Africa/Cairo',day:'numeric',month:'long'}).format(new Date(invite.expires))

/** Families read Arabic messages whatever language the manager uses. */
export function inviteMessage(invite:Invite,base:string|undefined) {
  const link = inviteLink(invite,base), code = groupCode(invite.secret)
  const whose = invite.role==='parent' ? 'حساب متابعة '+invite.students.join(' و') : 'حسابك'
  const login = whatsappNumber(invite.login) ? 'برقم الموبايل '+invite.login.replace(/^\+/,'00') : 'برمز الدخول '+invite.login
  return [
    'السلام عليكم ورحمة الله 🌷',
    whose+' في أكاديمية أوتاد جاهز.',
    ...(link ? ['افتح الرابط واختر كلمة المرور:',link,'','لو الرابط لم يفتح، اختر «تفعيل حساب» من صفحة الدخول واكتب الكود: '+code] :
      ['افتح التطبيق، واختر «تفعيل حساب» من صفحة الدخول، واكتب الكود: '+code]),
    'بعدها تدخل '+login+' وكلمة المرور.',
    'الكود لك وحدك وصالح حتى '+inviteDay(invite,'ar')+'.',
  ].join('\n')
}

export function noteText(note:Note<Problem|Concern>,t:T):string {
  const {value='',other=''} = note
  switch (note.code) {
    case 'student': return t('اكتب اسم الطالب.','Enter the student name.')
    case 'name': return t('راجع الاسم.','Check the name.')
    case 'long': return t('النص طويل أو فيه رموز غير مسموحة.','The text is too long or has unsupported characters.')
    case 'teacher': return t('اكتب اسم المعلم، أو اختر معلمًا للصفوف الفارغة.','Enter a teacher, or choose one for empty rows.')
    case 'teacherTwice': return t('يوجد أكثر من شخص بهذا الاسم. اكتب الاسم الكامل.','More than one person has this name. Use the full name.')
    case 'activity': return t('اكتب النشاط: أونلاين أو قرآن بالفرع أو كرة قدم أو معسكر أو دورة أو حضانة.','Use online, on-site, football, camp, course or nursery.')
    case 'age': return t('اكتب السن بالأرقام.','Enter the age as a number.')
    case 'phone': return t('الرقم غير مكتمل أو فيه حروف.','The number is incomplete or has letters.')
    case 'phoneUsed': return t('الرقم مستخدم لحساب آخر: ','This number belongs to: ')+other
    case 'codeUsed': return t('الكود مستخدم لطالب آخر: ','This code belongs to: ')+other
    case 'codeFormat': return t('اكتب الكود دون مسافات.','Enter the code without spaces.')
    case 'email': return t('راجع البريد.','Check the email.')
    case 'dates': return t('اكتب البداية والنهاية مثل 2027-01-31، والنهاية بعد البداية.','Enter a start and a later end, such as 2027-01-31.')
    case 'sessions': return t('اكتب عدد الحصص مع مدة الاشتراك.','Enter the number of lessons for this term.')
    case 'overlap': return t('للطالب اشتراك آخر في نفس المدة. راجعه من ملفه.','Another term covers these dates. Review it in the student profile.')
    case 'amount': return t('اكتب المبلغ بالأرقام فقط، مثل 350 أو 350.50.','Enter the amount as a number, such as 350 or 350.50.')
    case 'bothSides': return t('املأ «عليه» أو «له»، وليس الاثنين.','Fill in Owes or Credit, not both.')
    case 'currency': return t('العملات المتاحة EGP و USD.','Use EGP or USD.')
    case 'repeated': return t('هذا الصف مكرر في الملف.','This row is repeated in the file.')
    case 'accountOff': return t('حساب ولي الأمر موقوف. فعّله أولًا من الحسابات: ','This family account is off. Turn it on in Accounts first: ')+other
    case 'role': return t('الوظيفة: معلم أو إداري أو مدير.','Use teacher, coordinator or manager.')
    case 'studentTwice': return t('يوجد أكثر من طالب بهذا الاسم. اكتب كود الطالب.','Several students have this name. Add the student code.')
    case 'newTeacher': return t('معلم جديد سيُضاف، وحساب دخوله بعد إضافة موبايله: ','A new teacher will be added. Add a mobile later to give access: ')+value
    case 'twoNames': return t('نفس الموبايل باسمين: ','One mobile with two names: ')+value+t(' و',' and ')+other+t('. سيكون حسابًا واحدًا يرى كل الأبناء.','. This will be one account that sees all the children.')
    case 'noPhone': return t('بدون موبايل، فلن يُنشأ حساب لولي الأمر: ','No mobile, so no family account: ')+value
    case 'sameName': return t('يوجد طالب بنفس الاسم وكوده ','Another student has this name, code ')+other+t('. سيُضاف كطالب مختلف: ','. This will be a different student: ')+value
    case 'manager': return t('سيرى كل بيانات الأكاديمية كمدير: ','Will see all academy records as a manager: ')+value
    case 'noStaffPhone': return t('بدون موبايل، فلن يُنشأ له حساب دخول: ','No mobile, so no sign-in account: ')+value
    case 'balanceKept': return t('له رصيد سابق مسجّل بالفعل ولن يتغيّر: ','Already has a previous balance, which stays unchanged: ')+value
  }
}
export function noteWhere(note:Note<Problem|Concern>,t:T) {
  return [note.sheet==='team' ? t('الفريق','Team') : '',t('صف ','Row ')+note.row,note.field && t(...fieldNames[note.field])].filter(Boolean).join(' · ')
}
export function accountsProblem(code:string,t:T) {
  switch (code) {
    case 'CONFLICT': return t('تغيّرت بيانات الأكاديمية أثناء المراجعة. راجع النتيجة مرة أخرى ثم أكّد.','Academy records changed during your review. Check the result again, then confirm.')
    case 'LOGIN_USED': return t('الرقم أو الرمز مستخدم لحساب آخر بنفس الدور.','That number or code already belongs to another account with this role.')
    case 'INVALID': return t('راجع البيانات المكتوبة ثم أعد المحاولة.','Check what you entered and try again.')
    case 'RATE_LIMIT': return t('محاولات كثيرة. انتظر قليلًا.','Too many attempts. Wait a moment.')
    case 'TOO_LARGE': return t('الملف كبير. قسّمه إلى ملفات أصغر.','The file is too large. Split it into smaller files.')
    default: return t('لم نتأكد من الحفظ بسبب الاتصال. راجع القائمة قبل إعادة المحاولة.','The connection dropped before we could confirm. Check the list before trying again.')
  }
}
