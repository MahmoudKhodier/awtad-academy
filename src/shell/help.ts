import type { Role, Route, RouteName } from '../core/types'
import { normalize } from '../core/time.ts'

type Pair = [string, string]
export const groups = {
  classes: ['الحلقات', 'Lessons'], learn: ['الدراسة', 'Study'], mail: ['التواصل', 'Messages'],
  family: ['الحساب', 'Account'], fees: ['الاشتراك', 'Subscription'], work: ['إدارة العمل', 'Operations'],
  academy: ['الأكاديمية', 'Academy'],
} satisfies Record<string, Pair>
export type HelpGroup = keyof typeof groups
type Topic = { key: string; group: HelpGroup; question: Pair; detail: Pair; action: Pair; route: Route; tags: string }

export function topicsFor(role: Role, demo: boolean, held = false, football = false) {
  const list: Topic[] = []
  function add(group: HelpGroup, name: RouteName, sub: string | undefined, question: Pair, detail: Pair, action: Pair, tags = '') {
    list.push({ key: [group, name, sub].join('-'), group, question, detail, action, route: sub ? { name, sub } : { name }, tags })
  }
  const family = role === 'parent'
  const staff = role === 'coordinator' || role === 'manager'
  if (role === 'visitor') {
    add('family', demo ? 'contact' : 'login', demo ? 'familySignIn' : undefined, ['إزاي أدخل حسابي؟', 'How do I sign in?'],
      demo ? ['جرّب أي دور هنا من غير كلمة مرور. لحسابك الفعلي، افتح موقع أوتاد واختر «متابعة الطالب» ثم «الدخول بحساب جوجل» بالبريد المسجّل.',
        'Demo roles need no password. For your real account, choose Student follow-up on the academy website and sign in with your registered Google account.'] :
        ['اختر نوع الحساب ثم استخدم بيانات الدخول التي سلّمتها لك الأكاديمية. إذا أُتيح الدخول بجوجل فاستخدم البريد المسجّل. لاستعادة الحساب تواصل مع الإدارة.',
          'Choose your role and use the details provided by the academy. If Google sign-in is enabled, use the registered email. Contact the office for recovery.'],
      demo ? ['مراجعة رابط الموقع الرسمي', 'Review the official website link'] : ['اختيار الحساب', 'Choose an account'], 'جوجل رمز password login')
    if (!demo) add('family', 'activate', undefined, ['وصلني رابط أو كود تفعيل. أعمل إيه؟', 'I received an activation link or code. What now?'],
      ['افتح الرابط من رسالة الأكاديمية واختر كلمة المرور. لو الرابط لم يفتح، اضغط «تفعيل حساب» واكتب الكود. بعدها ادخل برقم موبايلك وكلمة المرور. نفس الخطوات لو نسيت كلمة المرور، بعد طلب كود جديد من الإدارة.',
        'Open the link in the academy’s message and choose a password. If it does not open, choose Activate account and enter the code. Then sign in with your mobile number. If you forget your password, ask the office for a new code and do the same.'],
      ['تفعيل حساب', 'Activate account'], 'دعوة واتساب نسيت كلمة المرور استعادة invite forgotten password whatsapp')
    add('work', 'contact', 'general', ['أنا معلّم أو إداري أو مدير، كيف أدخل؟', 'How do staff sign in?'],
      demo ? ['الحسابات هنا للتجربة فقط. اطلب رابط دخول الفريق وبيانات حسابك من مسؤول الأكاديمية. دخول وليّ الأمر بجوجل يخصّ الأسر فقط.',
        'These accounts are for practice. Ask the academy administrator for the staff link and your account details. Google sign-in is for families only.'] :
        ['اختر المعلّم أو الإداري أو الإدارة في شاشة الدخول، ثم اكتب رقم موبايلك أو رمز حسابك وكلمة المرور. لو هذه أول مرة، اطلب رابط التفعيل من مدير الأكاديمية. لا تشارك كلمة المرور.',
          'Choose Teacher, Coordinator or Manager on the sign-in screen. Use your mobile number or account code and your password. If this is your first time, ask the academy manager for an activation link. Keep your password private.'],
      ['تواصل مع الإدارة', 'Contact the office'], 'المعلم الاداري معلم موظف مدير الادارة staff teacher coordinator manager login password')
    add('academy', 'programs', undefined, ['إزاي أسجّل طالب جديد؟', 'How do I enrol?'],
      ['قارن بين الأنشطة وافتح تفاصيل النشاط المناسب. راجع بيانات الطالب وولي الأمر قبل تأكيد الطلب. في النسخة التجريبية يظل الطلب على جهازك.',
        'Compare programs, open one and check the student and guardian details before you confirm. Demo applications stay on this device.'],
      ['استعرض الأنشطة', 'Browse programs'], 'التحاق تقديم تسجيل activities apply')
    add('academy', 'registered', undefined, ['أتابع طلب التسجيل إزاي؟', 'How can I track my application?'],
      demo ? ['انسخ المرجع بعد الحفظ. افتح حساب «الإداري» على الجهاز نفسه ثم «طلبات الالتحاق»، وابحث بالمرجع أو باسم الطالب التجريبي.',
        'Copy the reference when you save. On this device, choose Coordinator, then Registrations, and search by reference or sample student name.']
        : ['انسخ المرجع بعد الإرسال واحتفظ به. إذا فقدته تواصل مع الإدارة على انفراد للتحقق من بيانات وليّ الأمر. لا تحتاج إلى إعادة التقديم.',
          'Keep the reference after submitting. If you lost it, contact the office privately to verify your guardian details. No need to reapply.'],
      ['متابعة طلب الالتحاق', 'Track an application'], 'متابعة الطلب مرجع التسجيل ضاع reference request status lost track')
    add('academy', 'about', undefined, ['أعرف فروع الأكاديمية منين؟', 'Where can I learn about the academy?'],
      ['راجع نبذة الأكاديمية وطريقة الدراسة، ثم افتح النشاط لمعرفة الفروع المتاحة له.', 'Read about the academy and check each program for its locations.'],
      ['عن أوتاد', 'About Awtad'], 'فروع عنوان locations')
  }
  if (family) {
    if (!football) add('classes', 'schedule', undefined, ['ألاقي رابط الحلقة فين؟', 'Where is my meeting link?'],
      ['افتح الحلقة القادمة من الجدول. اختَر دخول الحلقة عند إتاحة الرابط، أو انسخ رقم الاجتماع إن ظهر. لو الرابط ناقص اسأل الإدارة من تفاصيل الحلقة.',
        'Open the next lesson in Schedule. Join when the link is available or copy the meeting ID if shown. Use the lesson details to ask the office for a missing link.'],
      ['افتح جدول الحلقات', 'Open schedule'], 'زووم زوم لينك دخول حصة zoom meet online')
    if (held) add('classes', 'request', 'reactivate', ['إزاي أرجّع دخول الحلقة بعد الغياب؟', 'How can I restore lesson access?'],
      ['بعد غيابين متتاليين من غير عذر يتوقف الدخول أونلاين لهذا الطالب. اكتب سبب الغياب وراجع الطلب. تابع القرار في «طلباتي» قبل موعد الحلقة.',
        'After two consecutive unexcused absences, online entry is paused for this student. Explain the absence and follow the office decision in My requests.'],
      ['طلب إعادة التفعيل', 'Request reactivation'], 'حظر وقف تعليق attendance hold access')
    add('classes', 'change', 'temporary', ['أغيّر ميعاد حصة واحدة إزاي؟', 'How do I move just one lesson?'],
      ['اختَر الحلقة قبل بدايتها بست ساعات على الأقل. اختر موعدًا شاغرًا وراجع الملخص. إذا ظهر «تأكيد التغيير» يتغيّر الموعد فورًا، وإذا كان طلبًا يبقى الموعد الأصلي حتى الموافقة.',
        'Choose a lesson at least six hours ahead, then select an opening. A confirmed move takes effect immediately. A request keeps the original time until approval.'],
      ['تغيير لمرة واحدة', 'Move one lesson'], 'تعديل ميعاد موعد مؤقت تبديل reschedule temporary')
    add('classes', 'excuse', undefined, ['مش هقدر أحضر، أعتذر إزاي؟', 'What if I cannot attend?'],
      ['يُفضّل إبلاغنا قبل الحلقة بست ساعات. يظل الاعتذار متاحًا حتى البداية. يمكنك طلب التعويض مع الاعتذار أو لاحقًا.',
        'Please allow six hours if possible. You can submit an excuse until the start of the lesson. Ask for a make-up with the excuse or later.'],
      ['اعتذار عن حصة', 'Excuse an absence'], 'غياب اعتذار اعذار absence cancel')
    add('classes', 'change', 'makeup', ['إزاي أطلب تعويض؟', 'How do I request a make-up?'],
      ['اختر الحصة الأصلية وراجع المواعيد المتاحة وشروط التعويض. تابع ردّ الإدارة في «طلباتي» قبل الحضور.',
        'Select the original lesson and review the available slots and make-up conditions. Check My requests for approval before attending.'],
      ['تعويض حصة', 'Make-up request'], 'بدل تعويضات replacement makeup')
    add('classes', 'change', 'permanent', ['أغيّر الجدول الأسبوعي إزاي؟', 'How do I change weekly times?'],
      ['اختَر التغيير الدائم وحدّد الحصص المتكررة ومواعيدها الجديدة وسبب التغيير. راجع تاريخ السريان والملخص قبل الإرسال.',
        'Choose a permanent change, select the recurring lessons, new times and reason, then check the effective date and summary before sending.'],
      ['تعديل المواعيد الأسبوعية', 'Change weekly times'], 'دائم ميعاد رمضان مدرسة دراسة صلاة weekly permanent')
    add('classes', 'change', 'duration', ['ينفع أغيّر مدة الحلقة أو أزود عدد الحصص؟', 'Can I change the length or add lessons?'],
      ['اختَر المدة المطلوبة وراجع المواعيد الإضافية المتاحة وتاريخ البداية. طلب التعديل وحده لا يغيّر الاشتراك أو يسجّل دفعة.',
        'Choose the duration, review additional openings and check the start date. Submitting a request does not change the subscription or record a payment.'],
      ['المدة والحصص الإضافية', 'Length and extra lessons'], 'دقائق عدد زيادة وقت extra duration')
    add('classes', 'availability', undefined, ['أشوف المواعيد الفاضية فين؟', 'How can I check openings?'],
      ['اعرض الأوقات المتاحة للمعلّم. اختَر الموعد المناسب لبدء الطلب، ثم راجع اليوم والوقت بتوقيت القاهرة.',
        'Check teacher availability and choose an opening to start a request. Review the day and time in Cairo time.'],
      ['المواعيد المتاحة', 'View openings'], 'فراغ شاغر توقيت مصر free slots')
    add('classes', 'notices', undefined, ['إزاي أفتكر موعد الحصة؟', 'Can I get a reminder?'],
      ['من الإشعارات اختر التذكير المناسب واسمح بالتنبيهات على هذا الجهاز. لو التنبيهات غير مدعومة استخدم إضافة الموعد للتقويم.',
        'Choose a reminder in Notifications and allow alerts on this device. If alerts are unavailable, add the lesson to your calendar.'],
      ['ضبط التذكير', 'Set reminders'], 'تنبيه منبه اشعارات calendar notification alarm')
    add('learn', 'reports', undefined, ['أتابع الحضور والدرجات منين؟', 'Where are grades and attendance?'],
      ['في التقارير اختَر الشهر وحالة الحضور، ثم افتح الحصة لقراءة الدرجات والملاحظات المنشورة. الخانة الفارغة معناها أن الدرجة لم تُسجّل.',
        'Select a month and attendance status, then open a lesson for published grades and notes. A blank score means it has not been entered.'],
      ['تقارير الحصص', 'Lesson reports'], 'درجات غياب نسبة سلوك التزام تقييمات تحسن results progress marks')
    add('learn', 'quality', 'monthly', ['ألاقي ملخص الشهر فين؟', 'Where is the monthly review?'],
      ['اختَر الشهر في تقارير الطالب لقراءة متابعة المعلّم بعد نشرها. تفاصيل كل حصة موجودة في صفحة التقارير.',
        'Choose a month to see the published teacher review. Individual lesson details are in Reports.'],
      ['المستوى الشهري', 'Monthly progress'], 'تقارير شهرية تقييم monthly report')
    if (football) add('learn', 'reports', 'photos', ['فين صور التمارين؟', 'Where are training photos?'],
      ['اختَر اللاعب من حساب الأسرة وافتح صور التمارين. يعرض الألبوم ما شاركه المدرب لهذا اللاعب فقط. افتح تقرير تمرين معيّن لرؤية صوره.',
        'Choose the player in Family and open Training photos. Only photos the coach shares for this player appear. Open a training report for a single session.'],
      ['صور التمارين', 'Training photos'], 'كرة صور ألبوم مدرب football album coach')
    if (!football) add('learn', 'plan', undefined, ['إزاي أراجع آيات الحفظ؟', 'How do I revise?'],
      ['افتح ورد الحفظ أو المراجعة من الخطة. اختَر المصحف أو ربط الآيات أو التدريب. نص المصحف متاح على الجهاز، والتلاوة تحتاج اتصالًا.',
        'Open memorisation or revision in the plan. Read, link verses or practise. Quran text is available locally. Audio needs a connection.'],
      ['خطة الدراسة', 'Study plan'], 'منهج واجب الورد homework revision')
    add('learn', 'messages', 'assignments', ['ألاقي تكليفات المعلّم وأرد عليها إزاي؟', 'Where do I answer assignments?'],
      ['افتح التكليف لمراجعة الملف أو الرابط ثم اختَر «إجابة على التكليف». اضغط «تم الإنجاز» لتسجيل الحالة عند المعلّم. تقدر تتراجع عنها من نفس الصفحة.',
        'Open an assignment to review the file or link and choose Answer assignment. Mark it as complete to share its status with the teacher. You can undo this on the same page.'],
      ['تكليفات المعلّم', 'Teacher assignments'], 'تكليف واجبات إجابة كتب homework files done')
    add('learn', 'quality', 'rating', ['إزاي أقيّم المعلّم؟', 'How do I rate the teacher?'],
      ['اختَر عدد النجوم أو درجة دقيقة من ١٠. التعليق اختياري ويظهر مع التقييم للمعلّم والإدارة. يمكنك تحديثه بعد الحفظ.',
        'Choose stars or an exact score out of ten. The teacher and office can read your optional comment. You can update it later.'],
      ['تقييم المعلّم', 'Rate teacher'], 'تقييم المعلم رأي تعليق نجوم stars feedback')
    add('family', 'family', undefined, ['إزاي أتابع أكتر من طالب؟', 'How can I follow another child?'],
      ['اختَر اسم الطالب في حساب الأسرة. راجع الاسم أعلى الصفحة قبل فتح الجدول أو إرسال طلب. لكل طالب جدوله وتقاريره.',
        'Select a child in Family. Check the name before opening the schedule or sending a request. Each child has separate lessons and reports.'],
      ['تبديل الطالب', 'Switch student'], 'اخوة ابناء تبديل siblings children')
    add('family', 'link', undefined, ['إزاي أربط أخ أو أخت بالحساب؟', 'How do I link a sibling?'],
      ['بعد أن تتحقق الإدارة من صلة القرابة، افتح الدعوة وأكّد الربط من بريد الدخول. إذا لم تصلك دعوة، اطلب التحقق من الإدارة.',
        'Once the office verifies guardianship, confirm the invitation using your sign-in email. Without an invitation, ask the office to verify the link.'],
      ['ربط طالب', 'Link student'], 'إضافة كود أخوة siblings code')
    add('family', 'email', undefined, ['أغيّر البريد المسجّل إزاي؟', 'How do I update the registered email?'],
      ['لتغيير بريد دخول الأسرة، أكّد العنوان الحالي والجديد ثم سجّل الدخول من جديد. لتغيير بريد التواصل لطالب واحد، اختره من حساب الأسرة وقدّم طلبًا للإدارة.',
        'To change the family sign-in email, verify both addresses and sign in again. To change one student’s contact email, select the student in Family and send a request to the office.'],
      ['تعديل البريد', 'Change email'], 'ايميل جوجل gmail google')
    add('family', 'profile', undefined, ['ألاقي بيانات الطالب وصورته فين؟', 'Where is the student profile?'],
      ['افتح بيانات الطالب وراجع الاسم والكود والصورة. لو البيانات الأساسية محتاجة تصحيح ابعت طلبًا للإدارة.',
        'Open the student profile to review the name, code and photo. Ask the office to correct any identity details.'],
      ['بيانات الطالب', 'Student profile'], 'صورة شخصية avatar photo')
    add('fees', 'subscriptions', undefined, ['أعرف موعد التجديد أو أطلب إيقاف إزاي؟', 'How do I check renewal or request a stop?'],
      ['راجع تاريخ التجديد في تفاصيل الاشتراك. لو ظهر زر إيقاف التجديد، تقدر توقفه أو تتراجع قبل بداية المدة التالية. التوقف المؤقت والانسحاب يحتاجان موافقة الإدارة، وتقدر تتابعهما في «طلباتي».',
        'Check the renewal date in Subscription details. When Stop renewal is available, you can stop or undo it before the next term starts. A pause or withdrawal requires office approval. Follow it in My requests.'],
      ['تفاصيل الاشتراك', 'Subscription details'], 'تجديد إيقاف انسحاب اشتراكات pause renew cancel')
    add('fees', 'payments', 'new', ['أرفع إيصال التحويل إزاي؟', 'How do I upload a transfer receipt?'],
      ['تأكّد من الطالب والشهر والمبلغ وطريقة التحويل. أرفق صورة واضحة أو ملف PDF وراجع البيانات قبل الإرسال. رفع الإيصال لا يحوّل أموالًا.',
        'Check the student, month, amount and transfer method. Attach a clear image or PDF and review the details. Uploading proof never transfers money.'],
      ['إضافة إيصال', 'Add receipt'], 'دفع دفعه سداد اشتراك رسوم proof payment upload')
    add('fees', 'payments', undefined, ['أعرف الإيصال اتقبل ولا لأ إزاي؟', 'How do I check a receipt?'],
      ['افتح سجل المدفوعات واقرأ حالة المراجعة وسبب الرفض إن وُجد. راجع الملاحظة قبل رفع إيصال مصحّح لتفادي تكرار التحويل.',
        'Check the receipt history for review status and any rejection reason. Read the note before uploading corrected proof to avoid repeating a transfer.'],
      ['سجل المدفوعات', 'Payment history'], 'مرفوض رفض مدفوعات مصروفات receipt rejected')
    add('mail', 'request', undefined, ['أتابع رد الإدارة على طلبي فين؟', 'Where can I track a request?'],
      ['من «طلباتي» افتح الطلب للاطّلاع على حالته والرد وأي خطوة مطلوبة. تأكّد أنك اخترت الطالب الصحيح.',
        'Open My requests and select the request to check its status, response and any next step. Check the selected student.'],
      ['متابعة طلباتي', 'Track requests'], 'شكاوى طلباتي متابعة حالة status history')
    add('mail', 'request', 'support', ['إزاي أبلغ عن مشكلة أو أقدّم اقتراح؟', 'How can I get help from the office?'],
      ['اكتب التفاصيل وحدّد الحصة إن كانت المشكلة تخصها. أرسل الطلب ثم تابع الرد في «طلباتي». لا تكتب كلمة مرور أو رمز دخول.',
        'Describe the issue and select the lesson if relevant. Check My requests for a reply. Do not include a password or sign-in code.'],
      ['سؤال للإدارة', 'Ask the office'], 'شكوى مشكلة اقتراح مساعدة support complaint')
  }
  if (role === 'teacher') {
    add('classes', 'schedule', undefined, ['أسجّل الحضور والتقييم إزاي؟', 'How do I take attendance and assess a student?'],
      ['افتح الحصة من الجدول وسجّل حالة كل طالب. احفظ التقييم كمسودة لاستكماله أو انشره للأسرة. الدرجة صفر تُحتسب، أما الحقول الفارغة فلا تدخل في المتوسط.',
        'Open the lesson and record attendance for each student. Save a draft or publish to the family. Zero counts as a score. Blank fields are excluded from the mean.'],
      ['افتح حصصي', 'My schedule'], 'تحضير درجات مسودة نشر assessment marks draft')
    add('classes', 'availability', undefined, ['أحدّد وقتًا شاغرًا إزاي؟', 'How do I offer a weekly opening?'],
      ['اختر اليوم ووقت البداية والنهاية ومدة الحلقة. راجع التعارضات قبل الحفظ. إضافة وقت متاح لا تحجز حصة لطالب.',
        'Choose the day, start, end and lesson length. Check conflicts before saving. Offering a slot does not book it for a student.'],
      ['مواعيدي المتاحة', 'My openings'], 'فراغ فاضي slots availability')
    add('learn', 'quality', 'monthly', ['أكتب متابعة شهرية لطالب منين؟', 'Where do I write a monthly report?'],
      ['اختر الطالب والشهر، راجع تقييمات الحصص ثم اكتب المتابعة. تأكد من حالة النشر قبل إبلاغ الأسرة.',
        'Choose a student and month, review lesson assessments and write your summary. Check publication status before notifying the family.'],
      ['تقارير الطلاب', 'Student reports'], 'مستوى تقرير شهري monthly progress')
  }
  if (staff) {
    add('work', 'requests', undefined, ['أراجع طلبات أولياء الأمور إزاي؟', 'How do I review family requests?'],
      ['افتح الطلب وتأكد من الطالب والحصة وتاريخ السريان. راجع أي تعارض ثم اكتب الرد وتأكد من النتيجة قبل اعتماد القرار.',
        'Check the student, lesson and effective date. Review any conflict, write a response and check the result before committing the decision.'],
      ['طلبات الأسر', 'Family requests'], 'موافقة رفض تعديل مواعيد reactivation approve decisions')
    add('work', 'enrollments', undefined, ['أتابع طلبات الالتحاق فين؟', 'Where are new applications?'],
      ['اختَر طلب الالتحاق لمراجعة بيانات التسجيل والنشاط وحالة المتابعة. تحقّق من البيانات قبل اتخاذ قرار.',
        'Open an application and review the registration, program and follow-up status. Verify the details before making a decision.'],
      ['طلبات الالتحاق', 'Applications'], 'تقديم تسجيل enrolment admission')
    add('work', 'schedule', undefined, ['وصلني اعتذار من الأسرة خارج التطبيق. أسجّله إزاي؟', 'How do I record an excuse received outside the app?'],
      ['افتح الحصة واختَر «تسجيل اعتذار الأسرة» بجوار اسم الطالب. تأكّد من وليّ الأمر وحدّد وسيلة التواصل قبل الاعتماد. يظهر العذر باسم الإدارة، ويظل طلب التعويض خطوة منفصلة.',
        'Open the lesson and choose Record family excuse next to the student. Verify the guardian and select the contact method before approving. The office is credited, and a makeup needs a separate request.'],
      ['افتح المواعيد', 'Open schedule'], 'عذر اعتذار هاتف رسالة حضوري absence excuse')
    if (role === 'manager') add('work', 'schedule', 'season', ['إزاي أضبط مواعيد رمضان وإجازات العيد؟', 'How do I plan Ramadan and Eid lessons?'],
      ['اختر الفترة المعتمدة وحدّد حلقات الأونلاين. راجع المدة أو الإجازة وعدد الإشعارات قبل الحفظ. لإلغاء التغيير اختر «إعادة المواعيد الأصلية» وراجع أي تعارض.',
        'Choose the confirmed dates and select online lessons. Review lengths, holidays and notice counts before saving. To undo a change, choose Restore original lessons and check for conflicts.'],
      ['رمضان والعيدان', 'Ramadan and Eid'], 'رمضان عرفة عيد الفطر الأضحى إجازة مدة holiday Ramadan Eid')
    add('work', 'schedule', 'open', ['ألاقي حصة متاحة لطالب فين؟', 'How can I find a free lesson slot?'],
      ['افتح المواعيد الشاغرة، ثم راجع المعلّم والمدة والطلاب قبل تثبيت موعد جديد. تأكد من تاريخ الحصة بتوقيت القاهرة.',
        'Find openings and check the teacher, duration and students before booking. Verify the lesson date in Cairo time.'],
      ['المواعيد الشاغرة', 'Find openings'], 'جدولة حجز availability slots')
    add('work', 'payments', undefined, ['أراجع إيصالات الأسر إزاي؟', 'How do I review receipts?'],
      ['طابق بيانات الطالب والشهر والمبلغ وإثبات التحويل مع سجلات الأكاديمية. اكتب سببًا واضحًا عند الرفض.',
        'Match the student, month, amount and proof against academy records. Provide a clear reason for a rejection.'],
      ['مراجعة الإيصالات', 'Review receipts'], 'مدفوعات إثبات تحويل payment receipts')
    add('work', 'quality', 'quality', ['أسجّل ملاحظة على حلقة إزاي؟', 'How do I record a lesson observation?'],
      ['اختَر المعلّم والشهر والحصة ثم أكمل معايير المتابعة واحفظ الملاحظات.', 'Select the teacher, month and lesson, then complete the observation criteria and save the notes.'],
      ['متابعة الحلقات', 'Lesson observations'], 'إشراف جودة evaluation observation')
    if (role === 'manager') {
      add('work', 'staff', 'import', ['أضيف كل الطلاب والأسر مرة واحدة إزاي؟', 'How do I add all students and families at once?'],
        ['ارفع ملف Excel فيه صف لكل طالب: الاسم وولي الأمر والموبايل والمعلم، والرصيد السابق لو موجود. راجع النتيجة ثم أكّد. الصفوف التي تحتاج تصحيحًا لا توقف الباقي، وإعادة رفع الملف لا تكرر أحدًا.',
          'Upload an Excel file with one row per student: name, guardian, mobile, teacher and any previous balance. Review the result, then confirm. Rows that need fixing do not hold up the rest, and uploading again never adds anyone twice.'],
        ['إضافة من Excel', 'Add from Excel'], 'استيراد شيت رفع نقل بيانات أرصدة import spreadsheet upload balance')
      add('work', 'staff', 'accounts', ['أدي ولي أمر أو معلم حساب دخول إزاي؟', 'How do I give a guardian or teacher access?'],
        ['من «الحسابات والدعوات» أضف الحساب بالاسم والموبايل، ثم اضغط «إرسال واتساب». يفتح الشخص الرابط ويختار كلمة المرور. لو نسيها، ابعت له رابطًا جديدًا من نفس الصفحة.',
          'In Accounts and invitations, add a name and mobile, then choose Send on WhatsApp. The person opens the link and chooses a password. If they forget it, send a new link from the same page.'],
        ['الحسابات والدعوات', 'Accounts and invitations'], 'دعوة واتساب كلمة مرور دخول ربط طالب invite password link')
    }
    if (role === 'manager') add('work', 'staff', undefined, ['أتابع فريق العمل إزاي؟', 'Where can I review the team?'],
      ['افتح فريق العمل واختر العضو للاطّلاع على بياناته وتقرير مهامه.', 'Open Staff and choose a team member to review their details and work report.'],
      ['فريق العمل', 'Staff'], 'موظفين موظف staff work')
  }
  if (staff || role === 'teacher') {
    add('learn', 'library', 'assign', ['أرسل مادة دراسية لطالب إزاي؟', 'How do I assign a study resource?'],
      ['اختَر مادة معتمدة وطالبًا ثم راجع ما سيصله. روابط الاختبارات المخصصة للعاملين لا تظهر للطلاب.',
        'Choose an approved item and a student, then review the assignment. Staff-only exam links stay private.'],
      ['إرسال منهج لطالب', 'Assign materials'], 'تكليف ملف كتاب مكتبة homework library')
    add('learn', 'library', 'shared', ['أتابع إنجاز التكليفات منين؟', 'Where can I check assignment progress?'],
      ['افتح المواد المرسلة وصَفِّها حسب حالة الإنجاز. افتح التكليف لعرض الإجابات المرتبطة به.',
        'Filter assigned materials by completion status. Open an item to view the responses linked to it.'],
      ['المواد المرسلة', 'Assigned materials'], 'إنجاز واجبات إجابات assignments progress')
  }
  if ((family && !football) || role === 'teacher') {
    add('learn', 'learning', 'mushaf', ['أسمع آية وأشوف تفسيرها إزاي؟', 'How do I listen to a verse or read its tafsir?'],
      ['افتح المصحف وحدّد السورة والآية. من أدوات الآية اختَر التفسير أو الاستماع، واضبط القارئ والتكرار حسب احتياجك.',
        'Open the Quran, select a surah and verse, then choose tafsir or audio in the verse tools. Set the reciter and repeat count.'],
      ['افتح المصحف', 'Open Quran'], 'قرآن قارئ تلاوة تفسير استماع recitation audio surah')
    add('learn', 'learning', 'games', ['أتدرّب على الحفظ من غير ما أشوف الإجابة إزاي؟', 'How can I test my memorisation?'],
      ['اختر آيات التدريب ونوع التمرين. حاول التسميع قبل كشف الكلمات أو الإجابة. نتيجة التدريب الذاتي مستقلة عن درجات الحصص.',
        'Choose a passage and activity. Recite before revealing the words or answer. Self-practice results remain separate from official grades.'],
      ['تمارين الحفظ', 'Quran practice'], 'العاب اخفاء كلمات مراجعة الذاكرة practice games hide words')
  }
  if (role !== 'visitor') {
    add('mail', 'messages', 'compose', ['أبعت رسالة صوتية أو صورة إزاي؟', 'How do I send a voice note or photo?'],
      ['اختر المستلم ثم سجّل مقطعًا أو أرفق صورة. راجع المحتوى قبل الإرسال. الرسالة التي تتطلب تأكيد القراءة تحتاج نصًا مكتوبًا.',
        'Choose the recipient and record a clip or attach an image. Review the message before sending. A mandatory acknowledgement requires written text.'],
      ['رسالة جديدة', 'New message'], 'المعلم تسجيل صوت شات تواصل image voice note')
    add('mail', 'messages', 'audio', ['فين التسجيلات اللي وصلتني؟', 'Where are received voice notes?'],
      ['ابدأ بالتسجيلات الواردة وبدّل إلى المرسل لو بتدور على تسجيل بعته. اختَر الرسالة لتشغيله.',
        'Start with received voice notes or switch to Sent for your own recordings. Open a message to play the clip.'],
      ['التسجيلات الصوتية', 'Voice archive'], 'رسائل صوتية أرشيف تسجيلات audio recordings')
    add('mail', 'messages', 'images', ['ألاقي الصور القديمة فين؟', 'Where can I find earlier photos?'],
      ['افتح أرشيف الصور واختَر الوارد أو المرسل، ثم افتح الرسالة لعرض الصورة.',
        'Open the image archive and select Received or Sent, then open a message to view the image.'],
      ['أرشيف الصور', 'Image archive'], 'رسائل مرفقات صور photos attachments')
    add('mail', 'messages', 'sent', ['إزاي أراجع الرسائل اللي بعتها؟', 'How do I review messages I sent?'],
      ['اختَر فئة الرسالة أو ابحث عن جزء من نصها. افتح النتيجة للوصول إلى المحادثة كاملة.',
        'Filter by message category or search for a phrase. Open a match to see the full conversation.'],
      ['الرسائل المرسلة', 'Sent messages'], 'صادر مرسل أرشيف search sent')
  }
  add('academy', 'rules', undefined, ['إيه نظام الحلقات والإجازات؟', 'What are the lesson and holiday rules?'],
    ['راجع نظام الحلقات قبل تغيير المواعيد، وارجع لجدول الطالب لتأكيد موعد بعينه خصوصًا في رمضان والإجازات.',
      'Review the lesson rules and check the student schedule for a specific date, especially during Ramadan and holidays.'],
    ['نظام الحلقات', 'Lesson rules'], 'سياسة لائحة رمضان عيد holiday policy')
  add('academy', 'refund', undefined, ['إيه شروط الإلغاء والاسترداد؟', 'What are the refund terms?'],
    ['راجع الشروط الخاصة بالنشاط وتواصل مع الإدارة لتأكيد المبلغ والتاريخ قبل اتخاذ قرار.', 'Read the terms for your program and confirm amounts and dates with the office before deciding.'],
    ['شروط الاسترداد', 'Refund terms'], 'استرجاع إلغاء refund cancellation')
  add('academy', 'settings', undefined, ['أغيّر اللغة إزاي؟', 'How do I change the language?'],
    ['افتح الإعدادات واختَر العربية أو الإنجليزية. يمكنك الرجوع وتغييرها في أي وقت.',
      'Open Settings and choose Arabic or English. You can change back at any time.'],
    ['الإعدادات', 'Settings'], 'عربي انجليزي language english arabic')
  return list
}

export function searchTopics(items: Topic[], input: string, group?: HelpGroup) {
  // Ignore common Arabic prefixes and question words without treating short
  // substrings as a match for an unrelated name or a private student record.
  const words = (s: string) => normalize(s).replace(/[^a-z0-9\u0621-\u064a]+/g, ' ').trim().split(/ +/)
    .map(w => w.length > 4 ? w.replace(/^ال/, '') : w)
  const terms = words(input).filter(w => w && !['كيف', 'ازاي', 'اين', 'فين', 'هل', 'من', 'ما', 'عن', 'how', 'do', 'i', 'my', 'the', 'is', 'a', 'to', 'can', 'where'].includes(w))
  if (input.trim() && !terms.length) return []
  return items.filter(item => !group || item.group === group).map(item => {
    const title = words([...item.question, ...item.action, item.tags].join(' ')).join(' ')
    const corpus = title + ' ' + words(item.detail.join(' ')).join(' ')
    const rank = terms.reduce((sum, term) => sum + (title.includes(term) ? 1 : 0), 0)
    return { item, rank, match: terms.every(term => corpus.includes(term)) }
  }).filter(hit => hit.match).sort((a, b) => b.rank - a.rank).map(hit => hit.item)
}
