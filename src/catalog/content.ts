import type { Activity, T } from '../core/types'

export type Fact = [string, string]
export type Branch = 'first' | 'fifth'
export type Intent = 'join' | 'trial' | 'placement' | 'group' | 'private' | 'interest'
export const intents: Record<Activity, Intent[]> = {
  online: ['join', 'group'], onsite: ['join', 'placement', 'group', 'private'],
  football: ['trial', 'join'], camp: ['join'], nursery: ['interest'], course: ['interest'],
}

export function programName(t: T, activity: Activity) {
  return {
    online: t('حلقات القرآن أونلاين', 'Quran online'),
    onsite: t('حلقات القرآن في المقر', 'Quran at the academy'),
    football: t('أكاديمية كرة القدم', 'Football academy'),
    camp: t('كامب صراط', 'Sirat winter camp'),
    nursery: t('حضانة أوتاد', 'Awtad nursery'),
    course: t('كورسات ياسر ممدوح', 'Yasser Mamdouh’s courses'),
  }[activity]
}

export function branchName(t: T, branch: Branch) {
  return branch === 'first' ? t('التجمع الأول', 'First Settlement') : t('التجمع الخامس', 'Fifth Settlement')
}

export function intentName(t: T, intent: Intent, activity: Activity) {
  switch (intent) {
    case 'join': return activity === 'camp' ? t('طلب حجز صراط', 'Request a Sirat place') : t('طلب انضمام', 'Apply to join')
    case 'trial': return t('طلب تمرينة تجريبية مجانية', 'Request a free trial')
    case 'placement': return t('طلب تحديد مستوى', 'Request a placement assessment')
    case 'group': return t('استفسار عن مجموعة', 'Ask about a group')
    case 'private': return t('استفسار عن حلقة فردية', 'Ask about private lessons')
    case 'interest': return activity === 'nursery' ? t('استفسار عن الحضانة', 'Nursery enquiry') : t('تسجيل اهتمام', 'Register interest')
  }
}

export function refundDifference(t: T) {
  return t('حلقات الأونلاين · إذا ألغيت بعد الدفع وقبل بدء أول حلقة، تخصم الإدارة 10% من المبلغ المدفوع وتردّ الباقي. بعد بدء أول حلقة لا يُردّ الاشتراك.',
    'Online lessons · If you cancel after paying but before the first lesson starts, the office deducts 10% of your payment and refunds the rest. After the first lesson starts there is no refund.')
}

type Description = {
  lead: string
  timing: string
  location: string
  fee: string
  facts: Fact[]
}

export function describe(t: T, activity: Activity, branch: Branch = 'first'): Description {
  const first = branchName(t, 'first')
  switch (activity) {
    case 'online': return {
      lead: t('يشرح المعلّم معنى الآية ويستمع لتلاوتك قبل الانتقال للآية التالية.',
        'Your teacher explains each verse and listens to you recite before moving on.'),
      timing: t('حلقتان فرديتان أسبوعيًا على زووم، 30 دقيقة لكل حلقة.',
        'Two one-to-one 30-minute Zoom lessons per week.'),
      location: t('عن بُعد على زووم', 'Online via Zoom'),
      fee: t('اسأل عن رسوم الشهر ونصف الشهر.',
        'Ask about monthly or half-month fees.'),
      facts: [
        [t('البداية', 'Getting started'), t('يحدّد اختبار القراءة والتجويد نقطة البداية. نبدأ بالقاعدة النورانية لمن يحتاج إلى تأسيس. يمكن طلب وقت إضافي أو حلقات أكثر.',
          'A reading and tajweed assessment guides placement. Beginners can start with the Noorani Qaida. You can request longer or more frequent lessons.')],
        [t('خطة الطالب', 'Learning plan'), t('حفظ ومراجعة وفهم، مع مناهج تناسب السن مثل السيرة والحديث وآداب حامل القرآن.',
          'Memorisation, revision and meaning, with age-appropriate options including the Prophet’s life, hadith and Quran etiquette.')],
        [t('المتابعة', 'Family follow-up'), t('راجع الحضور وتقييمات الحلقات وخطة المراجعة من حساب ولي الأمر.',
          'Check attendance, lesson feedback and revision plans in the parent account.')],
      ],
    }
    case 'onsite': return {
      lead: t('نحدّد مستوى القراءة والحفظ والتجويد أولًا، ثم نضع خطة تناسب سرعة الطالب ونراجعها مع الأسرة.',
        'Start with a reading, memorisation and tajweed assessment. The teacher adjusts the plan as your child progresses.'),
      timing: t('تحدّد الإدارة مواعيد الحلقات المتاحة في كل فرع.', 'Contact the office for available times at each branch.'),
      location: branchName(t, branch) + t('، القاهرة الجديدة', ', New Cairo'),
      fee: branch === 'first'
        ? t('1,150 جنيهًا شهريًا مقابل 8 حصص في التجمع الأول. اسأل عن رسوم المجموعات والحلقات الفردية.',
          'EGP 1,150 per month for 8 sessions at First Settlement. Confirm group and private rates with the office.')
        : t('اسأل فرع التجمع الخامس عن الرسوم وعدد الحصص.', 'Ask Fifth Settlement about fees and session counts.'),
      facts: [
        [t('تحديد المستوى', 'Placement'), t('اتفق على موعد عبر واتساب قبل الانضمام. في التجمع الأول يتدرج الطلاب عبر خمسة مستويات.',
          'Arrange an assessment on WhatsApp before joining. First Settlement has five learning levels.')],
        [t('في الحلقة', 'During a lesson'), t('نتدرّب على القراءة الصحيحة، ونربط المعاني بالسلوك اليومي، ونراجع ما سبق حفظه.',
          'Practise correct recitation, connect meanings to everyday behaviour and revisit earlier passages.')],
        [t('مع ولي الأمر', 'With the family'), t('أهداف شهرية وسنوية ومتابعة للحضور والتقييم. يتاح الدفع من التطبيق الرسمي بعد تفعيل الحساب.',
          'Track monthly and annual goals, attendance and assessments. The official app accepts payments after account activation.')],
      ],
    }
    case 'football': return {
      lead: t('التسجيل وأول تمرينة مجانًا. يختار المدرّب المجموعة المناسبة لك.',
        'Registration and your first session are free. Your coach will recommend a group.'),
      timing: t('السبت والأربعاء · التجمع الأول', 'Saturday and Wednesday · First Settlement'),
      location: first + t('، القاهرة الجديدة', ', New Cairo'),
      fee: t('8 تمرينات بـ1,350 جنيهًا شهريًا.',
        'EGP 1,350 a month for 8 sessions.'),
      facts: [
        [t('مهارات الملعب', 'On the pitch'), t('تمرير ومراوغة وتسديد وتحكّم بالكرة مع تدريبات للسرعة والتوازن.',
          'Passing, dribbling, shooting and ball control alongside speed and balance exercises.')],
        [t('روح الفريق', 'Teamwork'), t('نتدرّب على التعامل مع الخسارة، واحترام الزملاء والحكم والمنافس.',
          'Learn to handle a loss and respect teammates, referees and opponents.')],
        [t('تقدّم اللاعب', 'Player progress'), t('يتابع ولي الأمر الحضور وتقييم المدرب بعد كل تمرين، ويطّلع على تقرير شهري.',
          'Parents can see attendance, coaching feedback after each practice and a monthly report.')],
      ],
    }
    case 'camp': return {
      lead: t('نشاط شتاء 2026 للأطفال من 7 إلى 12 سنة. أربعة لقاءات تجمع التعلّم واللعب، وتشمل رحلة تعليمية مجانية.',
        'Winter 2026 for ages 7–12. Four sessions of learning and play, including a free educational trip.'),
      timing: t('السبت، 9 صباحًا حتى 1 ظهرًا', 'Saturdays, 9 am to 1 pm'),
      location: first,
      fee: t('2,000 جنيه شهريًا لأربعة لقاءات. الأماكن محدودة والأولوية لمن يدفع أولًا. تأكد من توافر مكان قبل الدفع.',
        'EGP 2,000 per month for four meetings. Limited places go in payment order. Confirm availability before paying.'),
      facts: [
        [t('برنامج الأولاد', 'Boys’ programme'), t('اختيار القدوة والتعامل مع السوشيال ميديا ومواقف من السيرة والصحابة، مع البادل والسباحة وكرة القدم.',
          'Role models, social media and stories of the Prophet and his companions, with padel, swimming and football.')],
        [t('برنامج البنات', 'Girls’ programme'), t('نتعرّف على الصحابيات ونختار سلوكًا نطبّقه من آية، مع ورش فنية وطهي.',
          'Meet the women companions, put a verse into practice and try art and cooking workshops.')],
        [t('الحجز الرسمي', 'Official booking'), t('يحتاج نموذج الأكاديمية إلى اسم الطفل الثلاثي ورقم واتساب وبرنامج الأولاد أو البنات. تواصل مع الأكاديمية لتأكيد خطوات السداد.',
          'The academy form asks for the child’s three-part name, WhatsApp number and track. Confirm payment instructions with the academy.')],
        [t('كامب الصحبة', 'Sohba camp'), t('قريبًا. لم تُعلن مواعيد الحجز بعد.', 'Coming soon. Booking dates have yet to be announced.')],
      ],
    }
    case 'nursery': return {
      lead: t('رعاية للأطفال من سنتين إلى 5 سنوات. يتعلّم الطفل القرآن وأساسيات العربية والإنجليزية من خلال اللعب.',
        'Day care for ages 2–5, with Quran and introductory Arabic and English through play.'),
      timing: t('الأحد إلى الخميس، 8 صباحًا حتى 3 عصرًا', 'Sunday to Thursday, 8 am to 3 pm'),
      location: first,
      fee: t('اسأل الحضانة عن الرسوم الحالية وتوافر خصومات الافتتاح.', 'Ask the nursery about current fees and any remaining opening offers.'),
      facts: [
        [t('يوم الطفل', 'A day at nursery'), t('أنشطة حركية ورياضية، وأشغال يدوية لتنمية الإبداع، ورحلات للتعرّف على الطبيعة.',
          'Movement and sports, creative crafts and outings to explore nature.')],
        [t('عروض محدودة', 'Limited opening offers'), t('أُعلن عن خصم 50% لأول 10 أطفال و25% على الشهر الأول لطلاب مجموعات أوتاد. تأكد من استمرار العرض قبل الحجز.',
          'The opening announcement offered 50% off for the first 10 children and 25% off the first month for Awtad group students. Check availability first.')],
      ],
    }
    case 'course': return {
      lead: t('حلقات صاحب القرآن ولقاءات للشباب. اختر ما يهمك للاستفسار عن الإعلان القادم.',
        'Sahab Al Quran sessions and youth courses. Choose a topic to ask about the next announcement.'),
      timing: t('المواعيد لم تُعلن بعد', 'Dates to be announced'),
      location: t('يُحدّد مع الإعلان', 'To be announced'),
      fee: t('لم يُنشر سعر أو نموذج تسجيل لهذه الكورسات.', 'No fee or official enrolment form has been published.'),
      facts: [
        [t('تسجيل اهتمام فقط', 'Interest only'), t('اختيار «صاحب القرآن» أو «للشباب» لا يحجز مقعدًا. تابع أخبار الأكاديمية أو اسأل الإدارة.',
          'Expressing interest in Sahab Al Quran or youth courses does not reserve a place. Check with the academy for news.')],
      ],
    }
  }
}

/** Compact schedule and fee lines for the six programme cards. */
export function comparison(t:T,activity:Activity):[string,string,string?] {
  switch (activity) {
    case 'online': return [
      t('فردي على زووم · حلقتان أسبوعيًا، 30 دقيقة لكل حلقة','One to one on Zoom · Two 30-minute lessons a week'),
      t('اسأل عن رسوم الشهر ونصف الشهر','Ask for monthly or half-month fees')]
    case 'onsite': return [
      t('التجمع الأول · 8 حصص','First Settlement · 8 lessons'),
      t('1,150 جنيهًا شهريًا','EGP 1,150 a month'),
      t('التجمع الخامس · اسأل عن الرسوم','Fifth Settlement · Ask for fees')]
    case 'football': return [
      t('التجمع الأول · السبت والأربعاء، أول تمرينة مجانًا','First Settlement · Sat and Wed, first session free'),
      t('8 تمرينات بـ1,350 جنيهًا شهريًا','EGP 1,350 a month for 8 sessions')]
    case 'camp': return [
      t('من 7 إلى 12 سنة · السبت 9 ص – 1 ظ','Ages 7–12 · Saturdays, 9 am to 1 pm'),
      t('4 لقاءات بـ2,000 جنيه شهريًا','EGP 2,000 a month for 4 meetings')]
    case 'nursery': return [
      t('من سنتين إلى 5 سنوات · الأحد إلى الخميس، 8 ص حتى 3 م','Ages 2–5 · Sun–Thu, 8 am to 3 pm'),
      t('اسأل الحضانة عن الرسوم','Ask the nursery for fees')]
    case 'course': return [
      t('صاحب القرآن ولقاءات للشباب','Sahab Al Quran and youth courses'),
      t('تسجيل اهتمام · الموعد والسعر لم يُعلنا','Interest only · Dates and fees to be announced')]
  }
}
