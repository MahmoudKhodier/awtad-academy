import type { T } from '../core/types'
import { refundDifference, type Fact } from './content'

export type Policy = 'rules' | 'privacy' | 'refund'

export function policyCopy(t: T, policy: Policy): Fact[] {
  if (policy === 'rules') return [
    [t('الحلقة والمنهج', 'Lesson format and placement'),
      t('حلقتان فرديتان على زووم أسبوعيًا، 30 دقيقة لكل حلقة، مع إمكانية زيادة العدد أو المدة. يبدأ الطالب باختبار القراءة والتجويد، ويتعلّم المعنى ويتقن الحفظ قبل التقدّم.',
        'Two individual 30-minute Zoom lessons a week, with longer or extra sessions by request. A reading and tajweed assessment guides placement. Students understand and master each passage before moving on.')],
    [t('الاشتراك والتوقف', 'Subscriptions and pauses'),
      t('الاشتراك شهر كامل أو نصف شهر. يستمر التجديد التلقائي حتى توقفه الأسرة، دون سحب أموال تلقائيًا. يسري وقف التجديد الشهري من أول الشهر التالي. للاشتراك النصفي، راجع تاريخ التجديد في حسابك.',
        'Subscribe for a full month or half a month. Automatic renewal continues until the family stops it. No money is taken automatically. A monthly stop takes effect on the first of the next month. For a half-month plan, check the renewal date in your account.')],
    [t('موعد السداد والزيادة السنوية', 'Payment and annual increase'),
      t('يُدفع الاشتراك الشهري مقدمًا يوم 1. تتوقف الحلقات بعد حلقتين دون سداد. تزيد الرسوم 10% مرة واحدة في 1 يوليو من كل عام، مهما كان تاريخ الانضمام.',
        'Monthly fees are due in advance on the first. Lessons pause after two unpaid lessons. Fees increase by 10% once a year on 1 July, regardless of when you joined.')],
    [t('الاعتذار والتعويض', 'Absence notices and make-ups'),
      t('يمكنك الاعتذار حتى ما قبل بدء الحلقة، ويُفضّل إبلاغنا قبلها بـ6 ساعات. لا تُردّ قيمة الحلقة ولا تُرحّل للشهر التالي. يمكنك طلب تعويض، ويعتمد على انتظام الحضور.',
        'You can report an absence any time before the lesson starts, preferably 6 hours ahead. There is no refund or carry-over for a missed lesson. You can request a make-up, subject to regular attendance.')],
    [t('التأخّر والانقطاع', 'Late arrivals and interruptions'),
      t('يحق لك طلب تعويض حلقة كاملة إن تأخّر المعلّم ولو دقيقة. يعوّض المعلّم عطل اتصاله ولا يستبدل زووم بمكالمة هاتفية. إذا تأخّر الطالب أكثر من 5 دقائق، يمكن إنهاء الحلقة بلا تعويض. غيابان متتاليان بلا إبلاغ يوقفان الحلقات حتى يتواصل ولي الأمر مع الإدارة.',
        'Request a full make-up for even one minute of teacher delay. Teacher connection problems require a make-up, never a phone substitute. A learner over five minutes late may lose the lesson. Two consecutive unreported absences pause lessons until the guardian contacts the office.')],
    [t('مكان التعلّم', 'Learning environment'),
      t('اجلس إلى مكتب في مكان هادئ مع كاميرا ثابتة ومفتوحة. قد تُلغى الحلقة بلا تعويض عند إغلاق الكاميرا أو الحضور من سيارة أو مكان عام أو سرير أو أريكة.',
        'Use a desk and chair in a quiet place with a steady camera on. An off camera or joining from a car, public place, bed or sofa can mean cancellation without a make-up.')],
    [t('تغيير موعد حلقة واحدة', 'Rescheduling one lesson'),
      t('اختر موعدًا متاحًا قبل بدء الحلقة الأصلية بـ6 ساعات على الأقل. إذا بقي أقل من 6 ساعات يمكنك الاعتذار قبل بدايتها.',
        'Choose an available time at least 6 hours before the original lesson starts. With less than 6 hours left, you can still report an absence before the lesson starts.')],
    [t('تغيير الموعد الدائم', 'Changing the regular time'),
      t('تتاح فرصة مجانية عند بداية الدراسة وأخرى عند بداية الإجازة وأخرى في رمضان. يُعفى التغيير بسبب تغيّر مواقيت الصلاة من الرسوم. قد تستحق رسوم على تغييرات أخرى.',
        'One free change is available at the start of school, one at the start of the holidays and one in Ramadan. Changes due to shifts in prayer times are free. Other changes may carry a fee.')],
    [t('زيادة المدة أو عدد الحلقات', 'Longer or additional lessons'),
      t('إذا كان للطلب مبلغ مستحق، احفظ الطلب أولًا، ثم سدّد وارفع الإيصال فورًا أو خلال 24 ساعة من تقديمه. يُلغى الحجز المؤقت ويُتاح الموعد لغيرك دون إيصال مطابق. يبقى الحجز أثناء مراجعة الإيصال.',
        'If payment is due, save your request first, then pay and upload the receipt immediately or within 24 hours of applying. Without a matching receipt, the hold expires and the time is released. The hold stays in place during receipt review.')],
    [t('رمضان والعيدان', 'Ramadan and Eid'),
      t('في رمضان تقلّ مدة الحلقة من 30 إلى 25 دقيقة أو من 60 إلى 50 لدى المعلّمين الذين يتابعون أكثر من 30 طالبًا. يمكن طلب معلّم بديل للمدة الكاملة. الإجازتان المدفوعتان أسبوع للفطر وأسبوع للأضحى يبدأ يوم عرفة. تغطيهما الحلقات الإضافية في الأشهر الطويلة.',
        'In Ramadan, teachers with over 30 students shorten 30-minute lessons to 25 minutes and 60 to 50. Ask for an alternate teacher for full duration. Each Eid has a paid week off, with Eid al-Adha starting on Arafah day. Extra lessons in longer months offset these breaks.')],
    [t('خيارات الدراسة', 'Study options'),
      t('القاعدة النورانية 17 درسًا في الحروف والحركات وأحكام القراءة، وقد تستغرق 6 أشهر أو أكثر. تشمل الخيارات التالية الفقه والحديث والسيرة وقصص الأنبياء وآداب حامل القرآن وعلوم القرآن والعقيدة وحفظ الأزهر وبطاقات الأخلاق من 5 إلى 11 سنة.',
        'Noorani Qaida covers letters, vowel marks and reading rules in 17 lessons and can take six months or longer. Options include fiqh, hadith, the Prophet’s life, stories of prophets, Quran etiquette and sciences, creed, Al-Azhar memorisation and character cards for ages 5–11.')],
  ]
  if (policy === 'refund') return [
    [t('الاشتراكات الشهرية للأنشطة الأخرى', 'Other monthly programmes'),
      t('لحلقات المقر وكرة القدم والحضانة والكورسات، تذكر السياسة العامة ردّ المبلغ كاملًا قبل أول حصة في الشهر، والترحيل بموافقة الإدارة بدل الردّ بعد بدء الشهر. إذا بدأ الشهر ولم تُعقد أول حصة، تأكّد من الإدارة قبل الإلغاء.',
        'For on-site Quran lessons, football, nursery and courses, the general policy lists a full refund before the first session of the month and a possible credit by agreement instead of a refund once the month starts. If the month has started but the first session has not, check with the office before cancelling.')],
    [t('المعسكرات والفعاليات', 'Camps and events'),
      t('يُرد المبلغ كاملًا إذا ألغيت قبل الموعد بسبعة أيام على الأقل أو ألغت الأكاديمية الفعالية. لا استرداد عند الإلغاء بعد ذلك أو الغياب.',
        'A full refund applies if you cancel at least seven days in advance or the academy cancels. Later cancellations and no-shows are non-refundable.')],
    [t('أخطاء الدفع', 'Payment errors'),
      t('تُرد الزيادة كاملة عند الخصم المكرر أو دفع أكثر من قيمة الفاتورة أو حدوث خطأ من الأكاديمية.',
        'Duplicate charges, overpayments and errors by the academy qualify for a full refund of the excess.')],
    [t('طلب الاسترداد خلال 14 يومًا', 'Request within 14 days'),
      t('اتصل بالأكاديمية أو راسلها بالبريد خلال 14 يومًا من الدفع مع اسم الطالب والفاتورة أو الشهر والسبب. تردّ الإدارة خلال 3 أيام عمل.',
        'Phone or email the academy within 14 days of payment. Include the student name, invoice or month and reason. The office responds within three business days.')],
    [t('طريقة الردّ ومدته', 'How and when funds return'),
      t('تشمل السياسة الدفع الإلكتروني والنقدي والتحويل. يعود الدفع الإلكتروني إلى البطاقة أو المحفظة نفسها خلال 7 إلى 14 يوم عمل من الموافقة بحسب البنك. يُردّ النقد في الفرع.',
        'The policy covers online payments, cash and transfers. Electronic refunds go to the original card or wallet in 7–14 business days from approval, depending on the bank. Cash is returned at the branch.')],
  ]
  return [
    [t('بيانات الأسرة والطالب', 'Family and learner records'),
      t('يدخل ولي الأمر بيانات الطفل أو تُدخلها الإدارة بموافقته. تشمل البيانات الاسم والعمر والفرع والمستوى ووسائل التواصل والطلبات والمواعيد والحضور والخطط والتقارير والرسائل والصور وبيانات الفواتير.',
        'Guardians register children or authorise staff to do so. Records include name, age, branch, level, contact details, applications, times, attendance, plans, reports, messages, photos and billing details.')],
    [t('الغرض والصلاحيات', 'Use and access'),
      t('تستخدم الأكاديمية البيانات للتنظيم والمتابعة والتواصل والرسوم والاسترداد، ولا تبيعها أو تستخدمها للإعلانات. يطّلع ولي الأمر على أبنائه، والمعلّم على طلابه، وإدارة الفرع على طلاب الفرع. صور النشاط مخصصة لأولياء الأمور المعنيين.',
        'Records support scheduling, progress, communication, fees and refunds. The academy says it does not sell or use them for advertising. Parents see their own children, teachers their learners and branch staff their branch. Activity photos are limited to relevant families.')],
    [t('الخدمات والدفع على الموقع الرسمي', 'Services and payments on the official site'),
      t('تذكر السياسة Supabase للبيانات وVercel للاستضافة وPaymob للدفع. تتلقى الأكاديمية النتيجة والمرجع دون أرقام البطاقات أو تفاصيل المحافظ. قد تفصح عن بيانات لجهة مختصة وفق القانون المصري.',
        'The policy names Supabase for data, Vercel for hosting and Paymob for payments. The academy receives a result and reference without card numbers or wallet details. Egyptian law may require disclosure to competent authorities.')],
    [t('الحماية ومدة الاحتفاظ', 'Protection and retention'),
      t('تصف السياسة اتصالًا مشفرًا وصلاحيات محدّدة ورمز دخول على الجهاز واشتراكًا اختياريًا في الإشعارات. تُحفظ بيانات الطالب مدة الاشتراك ثم بقدر ما يلزم للمحاسبة والقانون قبل حذفها.',
        'The policy describes encrypted connections, limited access, a device sign-in token and optional notifications. Records remain through enrolment and then as needed for accounting or legal obligations before deletion.')],
    [t('حقوق ولي الأمر', 'Guardian rights'),
      t('تواصل مع الأكاديمية للحصول على نسخة أو تصحيح البيانات أو طلب حذفها بعد انتهاء الاشتراك. يمكن إيقاف الإشعارات في أي وقت. راجع النسخة المنشورة لمعرفة التحديثات.',
        'Contact the academy to obtain a copy, correct records or request deletion after enrolment ends. Turn off notifications at any time. Check the published policy for updates.')],
  ]
}

export function policyWarning(t: T, policy: Policy, demo: boolean) {
  if (policy !== 'privacy') return refundDifference(t)
  return demo
    ? t('هذه نسخة تجريبية. استخدم بيانات وهمية فقط. تبقى الطلبات المحفوظة على هذا الجهاز وقد يراها مستخدمو أدوار التجربة الأخرى. تبقى المسودات في الذاكرة حتى إغلاق التطبيق أو إعادة التحميل. الروابط الخارجية لها سياساتها الخاصة.',
      'This is a demo. Use fictional details only. Saved requests stay on this device and may be visible to other demo roles. Drafts stay in memory until close or reload. External sites have their own policies.')
    : t('يصل الطلب إلى الإدارة عند تأكيد الإرسال. تبقى المسودة ومعاينة آخر طلب في الذاكرة حتى الإغلاق أو إعادة التحميل. عند اختيار فتح مسودة واتساب، يصل النص المعروض إلى واتساب وقد يُحفظ الرابط في سجل المتصفح.',
      'The office receives your confirmed application. Drafts and the latest preview stay in memory until close or reload. If you open a WhatsApp draft, WhatsApp receives the text shown and your browser may keep the link in its history.')
}
