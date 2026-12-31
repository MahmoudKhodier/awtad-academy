import {locale} from '../core/time.ts'
import type {Lang, T} from '../core/types'
import {groupCode} from './activation.ts'
import type {Invite} from './client'
import {fieldNames, whatsappNumber, type StudentField} from './columns.ts'
import type {Concern, Note, Problem, Question} from './plan'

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
    case 'codeUsed': return t('الكود في التطبيق للطالب: ','In the app, this code belongs to: ')+other+t('. لو هو نفس الطالب، اكتب اسمه كما في التطبيق.','. If this is the same student, use the name in the app.')
    case 'codeFormat': return t('اكتب الكود دون مسافات.','Enter the code without spaces.')
    case 'email': return t('راجع البريد.','Check the email.')
    case 'dates': return t('اكتب البداية والنهاية مثل 2027-01-31، والنهاية بعد البداية.','Enter a start and a later end, such as 2027-01-31.')
    case 'sessions': return t('اكتب عدد الحصص مع مدة الاشتراك.','Enter the number of lessons for this term.')
    case 'amount': return t('اكتب المبلغ رقمًا واضحًا، مثل 1500 أو 350.50، دون معادلة.','Enter a plain number, such as 1500 or 350.50, without a formula.')
    case 'bothSides': return t('املأ «عليه» أو «له»، وليس الاثنين.','Fill in Owes or Credit, not both.')
    case 'currency': return t('العملات المتاحة EGP و USD، ونفس العملة في خانة المبلغ وعمود العملة.','Use EGP or USD, and the same currency in the amount and the currency column.')
    case 'repeated': return t('هذا الصف مكرر في الملف.','This row is repeated in the file.')
    case 'accountOff': return t('حساب ولي الأمر موقوف. فعّله أولًا من الحسابات: ','This family account is off. Turn it on in Accounts first: ')+other
    case 'role': return t('الوظيفة: معلم أو إداري أو مدير.','Use teacher, coordinator or manager.')
    case 'studentTwice': return t('يوجد أكثر من طالب بهذا الاسم. اكتب كود الطالب.','Several students have this name. Add the student code.')
    case 'formula': return t('الخانة فيها معادلة بلا ناتج. افتح الملف في Excel واحفظه، أو اكتب القيمة.','This cell has a formula without a result. Open and save the file in Excel, or type the value.')
    case 'codePhone': return t('الكود لطالب، والموبايل لأسرة طالب آخر بنفس الاسم. راجع الكود والموبايل.','The code belongs to one student and the mobile to the family of another with the same name. Check both.')
    case 'teacherRow': return t('صحّح صف هذا المعلم في ورقة الفريق أولًا.','Fix this teacher’s row in the team sheet first.')
    case 'staffOff': return t('هذا الشخص موقوف في التطبيق. فعّله من «الفريق» أولًا، أو اكتب شخصًا آخر.','This person is inactive in the app. Turn them on in Team first, or enter someone else.')
    case 'newTeacher': return t('معلم جديد سيُضاف، وحساب دخوله بعد إضافة موبايله: ','A new teacher will be added. Add a mobile later to give access: ')+value
    case 'twoNames': return t('نفس الموبايل باسمين: ','One mobile with two names: ')+value+t(' و',' and ')+other+t('. سيكون حسابًا واحدًا يرى كل الأبناء.','. This will be one account that sees all the children.')
    case 'noPhone': return t('بدون موبايل، فلن يُنشأ حساب لولي الأمر: ','No mobile, so no family account: ')+value
    case 'sameName': return t('يوجد طالب بنفس الاسم وكوده ','Another student has this name, code ')+other+t('. سيُضاف كطالب مختلف: ','. This will be a different student: ')+value
    case 'manager': return t('سيرى كل بيانات الأكاديمية كمدير: ','Will see all academy records as a manager: ')+value
    case 'noStaffPhone': return t('بدون موبايل، فلن يُنشأ له حساب دخول: ','No mobile, so no sign-in account: ')+value
    case 'codeKept': return t('موجود بالفعل، وكوده في التطبيق يبقى ','Already added. The code in the app stays ')+other+': '+value
    case 'byName': return t('بدون موبايل في الملف، فاعتبرناه الطالب الموجود وكوده ','No mobile in the file, so we matched the existing student with code ')+other+': '+value
    case 'alike': return t('اسم قريب من طالب آخر في نفس الأسرة، وسيُضاف كطالب مختلف: ','A similar name in the same family. This will be a different student: ')+value+' · '+other
    case 'joins': return t('طالب موجود، وسيراه أيضًا حساب ','An existing student will also be visible to ')+other+': '+value
    case 'renamed': return t('المعلم تغيّر اسمه في التطبيق: ','This teacher was renamed in the app: ')+value+' ← '+other
    case 'staffNumber': return t('رقم الدخول الحالي لن يتغيّر. تعديله من «الحسابات»: ','The current sign-in number stays. Change it in Accounts: ')+value+' · '+other
    case 'kept': return t('بيانات مختلفة عن التطبيق ولم نغيّرها (','Details that differ from the app, left as they are (')+
      other.split(',').map(f => t(...fieldNames[f as StudentField])).join(t('، ',', '))+t('). عدد الطلاب: ','). Students: ')+value
    case 'termKept': return t('اشتراكه المسجّل في التطبيق لن يتغيّر (','The term in the app stays as it is (')+other+'): '+value
    case 'termBilling': return t('اشتراكه الحالي مسعّر أو قرار تجديده مفتوح، فلن نضيف مدة الملف. راجعه من «الاشتراكات»: ','The current term is priced or its renewal is still open, so the term in the file was left out. Review it in Subscriptions: ')+value
    case 'balanceVoid': return t('هذا الرصيد أُلغي من التطبيق ولن يعود: ','This balance was cancelled in the app and will not return: ')+value
    case 'dayFirst': return t('قرأنا التواريخ باليوم أولًا: ','Dates are read day first: ')+value+' = '+other
    case 'balanceKept': return t('له رصيد سابق مسجّل بالفعل ولن يتغيّر: ','Already has a previous balance, which stays unchanged: ')+value
  }
}
export function questionText({code,name,phone,options}:Question,t:T) {
  const now = options.map(o => [o.name,o.detail].filter(Boolean).join(' · ')).join(t('، ',', '))
  switch (code) {
    case 'sameStudent': return {title:t('هل هو نفس الطالب؟','Is this the same student?'),
      detail:t('يوجد في التطبيق طالب باسم مطابق أو قريب، لكن بياناته مختلفة عن الملف.','The app has a student with the same or a similar name, but other details differ.')}
    case 'otherNumber': return {title:t('رقم مختلف لولي الأمر','A different guardian mobile'),
      detail:name+t(' مرتبط الآن بحساب: ',' is now linked to: ')+now+t('. الرقم في الملف: ','. Number in the file: ')+phone+
        t('. لو الرقم تغيّر، عدّله من «الحسابات والدعوات».','. If the number changed, edit it in Accounts and invitations.')}
    case 'removed': return {title:t('رقم أُلغي ربطه بالطالب','A number that was unlinked'),
      detail:t('الرقم ','The number ')+phone+t(' كان يرى بيانات ',' could see the records of ')+name+t('، ثم أُلغي ذلك من التطبيق.',', and was later removed in the app.')}
    case 'oldNumber': return {title:t('رقم قديم لأسرة موجودة','An old number of an existing family'),
      detail:t('الرقم ','The number ')+phone+t(' تغيّر في التطبيق. الحساب الآن: ',' was changed in the app. The account is now: ')+now+t('. من ولي أمر ','. Who is the guardian of ')+name+t('؟','?')}
  }
}
/** Every answer in words that say what will happen. */
export function questionChoices({code,phone,options}:Question,t:T):[string,string][] {
  if (code==='sameStudent') return [...options.map(o => [o.id,t('نفس الطالب: ','Same student: ')+[o.name,o.detail].filter(Boolean).join(' · ')] as [string,string]),
    ['new',t('طالب مختلف، أضفه','A different student, add them')]]
  if (code==='oldNumber') return [...options.map(o => [o.id,t('نفس الأسرة: ','Same family: ')+[o.name,o.detail,o.off && t('الحساب موقوف، فعّله أولًا','account is off, turn it on first')].filter(Boolean).join(' · ')] as [string,string]),
    ['add',t('أسرة أخرى، حساب جديد برقم ','Another family, new account for ')+phone]]
  return [['keep',code==='removed' ? t('بدون هذا الرقم','Leave this number out') : t('الحساب الحالي فقط','Current account only')],
    ['add',t('السماح أيضًا للرقم ','Also give access to ')+phone]]
}
export function noteWhere(note:Note<Problem|Concern>,t:T) {
  if (note.code==='kept' || note.code==='dayFirst') return t('الطلاب','Students')
  return [note.sheet==='team' ? t('الفريق','Team') : '',t('صف ','Row ')+note.row,note.field && t(...fieldNames[note.field])].filter(Boolean).join(' · ')
}
export function accountsProblem(code:string,t:T) {
  switch (code) {
    case 'CONFLICT': return t('تغيّرت بيانات الأكاديمية أثناء المراجعة. راجع النتيجة مرة أخرى ثم أكّد.','Academy records changed during your review. Check the result again, then confirm.')
    case 'LOGIN_USED': return t('الرقم أو الرمز مستخدم لحساب آخر بنفس الدور.','That number or code already belongs to another account with this role.')
    case 'STAFF_EXISTS': return t('يوجد في الفريق شخص بهذا الاسم. اختره من القائمة، أو اكتب اسمًا يميّز الشخص الجديد.','Someone on the team has this name. Choose them from the list, or use a name that tells them apart.')
    case 'ACCOUNT_CHANGED': return t('مدير آخر غيّر هذا الحساب. هذه بياناته الآن. راجعها ثم أعد المحاولة.','Another manager changed this account. These are the current details. Review them and try again.')
    case 'INVALID': return t('راجع البيانات المكتوبة ثم أعد المحاولة.','Check what you entered and try again.')
    case 'RATE_LIMIT': return t('محاولات كثيرة. انتظر قليلًا.','Too many attempts. Wait a moment.')
    case 'TOO_LARGE': return t('الملف كبير. قسّمه إلى ملفات أصغر.','The file is too large. Split it into smaller files.')
    default: return t('لم نتأكد من الحفظ بسبب الاتصال. راجع القائمة قبل إعادة المحاولة.','The connection dropped before we could confirm. Check the list before trying again.')
  }
}
