import type { T } from '../core/types'

export const academyHost = 'https://awtad-academy.vercel.app'
export const publicPhones = {
  office: '201066089391', enquiries: '201067955846', onsite: '201070314483',
  camp: '201070029282', nursery: '201035572314',
}
export const publicEmail = 'awtadteam9@gmail.com'

export type Destination = {
  kind: 'phone' | 'whatsapp' | 'mail' | 'link'
  title: string
  href: string
  recipient: string
  text?: string
}

// Public enquiries are deliberately separate from an accepted application.
// Never accept a URL, message, student detail or telephone number from a route or draft.
export function destinations(t: T) {
  const whatsapp = (title: string, number: string, text: string): Destination => ({
    kind: 'whatsapp', recipient: '+' + number, text, title, href: 'https://wa.me/' + number + '?text=' + encodeURIComponent(text),
  })
  const call = (title: string, number: string): Destination => ({
    kind: 'phone', recipient: '+' + number, title, href: 'tel:+' + number,
  })
  const mail = (title: string, text: string): Destination => ({
    kind: 'mail', recipient: publicEmail, title, text, href: 'mailto:' + publicEmail + '?body=' + encodeURIComponent(text),
  })
  const link = (title: string, href: string): Destination => ({kind: 'link', title, recipient: href, href})
  const p = publicPhones
  return {
    general: whatsapp(t('واتساب الاستفسارات', 'General WhatsApp'), p.enquiries,
      t('السلام عليكم، أود معرفة المزيد عن أنشطة أكاديمية أوتاد.', 'Hello, could you tell me more about Awtad Academy’s programmes?')),
    online: whatsapp(t('واتساب الحلقات الأونلاين', 'Ask about online lessons'), p.enquiries,
      t('السلام عليكم، ما السن المناسب والمواعيد والرسوم لحلقات القرآن الفردية على زووم؟', 'Hello, what ages, times and fees apply to one-to-one Quran lessons on Zoom?')),
    onlineGroup: whatsapp(t('استفسار عن مجموعة أونلاين', 'Ask about an online group'), p.enquiries,
      t('السلام عليكم، هل توجد حلقات قرآن جماعية أونلاين؟ وما السن المناسب والمواعيد والرسوم؟', 'Hello, do you offer online Quran groups? What are the ages, times and fees?')),
    onsite: whatsapp(t('تحديد مستوى عبر واتساب', 'Arrange placement on WhatsApp'), p.onsite,
      t('السلام عليكم، أود تحديد موعد لاختبار مستوى القرآن في المقر. ما المواعيد المتاحة؟', 'Hello, could we arrange an in-person Quran placement assessment? What times are available?')),
    group: whatsapp(t('استفسار عن مجموعة في المقر', 'Ask about a group at the academy'), p.onsite,
      t('السلام عليكم، أود معرفة الفروع والمواعيد ورسوم حلقات القرآن الجماعية في المقر.', 'Hello, which branches offer Quran groups? Please share times and fees.')),
    private: whatsapp(t('استفسار عن حلقة فردية في المقر', 'Ask about private lessons at the academy'), p.onsite,
      t('السلام عليكم، ما المواعيد والفروع والرسوم المتاحة لحلقة قرآن فردية في المقر؟', 'Hello, which branches offer private Quran sessions? Please share times and fees.')),
    football: whatsapp(t('واتساب كرة القدم', 'Ask about football'), p.enquiries,
      t('السلام عليكم، ما الأعمار المناسبة لتدريب كرة القدم؟ وفي أي ساعة تبدأ التمرينة التجريبية المجانية؟', 'Hello, which ages can join football training and what time does the free trial start?')),
    course: whatsapp(t('واتساب الكورسات', 'Ask about courses'), p.enquiries,
      t('السلام عليكم، متى تعلنون تفاصيل حلقات صاحب القرآن وكورسات الشباب؟', 'Hello, when will you announce Sahab Al Quran and youth course details?')),
    nursery: whatsapp(t('واتساب الحضانة', 'Nursery WhatsApp'), p.nursery,
      t('السلام عليكم، هل توجد أماكن في حضانة أوتاد؟ وما الرسوم وخطوات الحجز؟', 'Hello, are there places at Awtad nursery? What are the fees and booking steps?')),
    camp: whatsapp(t('واتساب صراط', 'Sirat WhatsApp'), p.camp,
      t('السلام عليكم، هل ما زالت هناك أماكن في برنامج صراط؟ أرجو تأكيد المواعيد وخطوات الحجز ورقم التحويل المعتمد.', 'Hello, are there still places for Sirat? Please confirm dates, booking steps and the approved transfer number.')),
    officeCall: call(t('هاتف الأكاديمية', 'Academy phone'), p.office),
    onsiteCall: call(t('هاتف تحديد المستوى', 'Placement phone'), p.onsite),
    nurseryCall: call(t('هاتف الحضانة', 'Nursery phone'), p.nursery),
    email: mail(t('بريد الأكاديمية', 'Academy email'), t('السلام عليكم، لديّ استفسار عن أنشطة أكاديمية أوتاد.', 'Hello, I have a question about Awtad Academy’s programmes.')),
    refundEmail: mail(t('استفسار عن الاسترداد', 'Ask about a refund'), t('السلام عليكم، أود معرفة شروط الاسترداد المطبّقة على اشتراكي وخطوات تقديم الطلب.', 'Hello, which refund terms apply to my subscription and how do I submit a request?')),
    privacyEmail: mail(t('استفسار عن بيانات الطالب', 'Ask about student data'), t('السلام عليكم، كيف أطلب نسخة من بيانات الطالب أو تصحيحها أو حذفها؟', 'Hello, how do I request a copy, correction or deletion of a student’s data?')),
    map: link(t('خريطة التجمع الأول', 'First Settlement map'), 'https://maps.app.goo.gl/h4obzK4mUaobmFzNA'),
    campForm: link(t('نموذج صراط الرسمي', 'Official Sirat form'), 'https://forms.gle/WAgG2UbeUrAzdRDq9'),
    campPoster: link(t('إعلان صراط', 'Sirat poster'), academyHost + '/sirat-program.jpg'),
    campDetails: link(t('تفاصيل صراط', 'Sirat brochure'), academyHost + '/sirat-details.jpg'),
    nurseryPoster: link(t('إعلان الحضانة', 'Nursery poster'), academyHost + '/nursery-poster.jpg'),
    home: link(t('موقع أوتاد الرسمي', 'Official Awtad website'), academyHost + '/'),
    privacy: link(t('سياسة الخصوصية المنشورة', 'Published privacy policy'), academyHost + '/privacy'),
    refund: link(t('سياسة الاسترداد المنشورة', 'Published refund policy'), academyHost + '/refund'),
    contact: link(t('صفحة التواصل المنشورة', 'Official contact page'), academyHost + '/contact'),
    facebook: link('Facebook', 'https://www.facebook.com/yassermamdouh4'),
    youtube: link('YouTube', 'https://www.youtube.com/channel/UC4a5m_aUZQ-PARanwoOKHAw'),
    instagram: link('Instagram', 'https://www.instagram.com/yassermamdouhofficial/'),
    tiktok: link('TikTok', 'https://www.tiktok.com/@yasser.mamdouh.official'),
    x: link('X', 'https://x.com/yasseralmamdouh'),
  }
}
export type LinkId = keyof ReturnType<typeof destinations>
export function resolveDestination(t: T, id?: string) {
  const links = destinations(t)
  return id && Object.prototype.hasOwnProperty.call(links, id) ? links[id as LinkId] : undefined
}
